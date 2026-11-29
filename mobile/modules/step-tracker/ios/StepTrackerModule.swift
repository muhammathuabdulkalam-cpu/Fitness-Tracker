import ExpoModulesCore
import HealthKit
import Security

public final class StepTrackerModule: Module {
  private let healthStore = HKHealthStore()
  private var observerQuery: HKObserverQuery?
  private let stepsKey = "afzyfit.steps.today"
  private let enabledKey = "afzyfit.steps.enabled"
  private let pausedByUserKey = "afzyfit.steps.pausedByUser"
  private let configuredKey = "afzyfit.steps.configured"
  private let uidKey = "afzyfit.steps.uid"
  private let apiKey = "afzyfit.steps.apiKey"
  private let syncUrlKey = "afzyfit.steps.syncUrl"
  private let keychainService = "com.afzyfit.steptracker"
  private let refreshTokenKey = "firebase.refreshToken"

  public func definition() -> ModuleDefinition {
    Name("StepTracker")

    OnCreate {
      if UserDefaults.standard.bool(forKey: self.enabledKey) {
        self.registerBackgroundObserver()
        self.refreshTodayAndSync(active: true)
      }
    }

    AsyncFunction("startTracking") { (uid: String, refreshToken: String, apiKey: String, syncUrl: String, date: String, initialSteps: Int, promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable(),
            let stepType = HKObjectType.quantityType(forIdentifier: .stepCount) else {
        promise.reject("STEP_SOURCE_UNAVAILABLE", "Apple Health step data is not available on this device.")
        return
      }

      self.healthStore.requestAuthorization(toShare: [], read: [stepType]) { granted, error in
        if let error {
          promise.reject("HEALTH_PERMISSION_FAILED", error.localizedDescription)
          return
        }
        guard granted else {
          promise.reject("HEALTH_PERMISSION_DENIED", "Allow AfzyFit to read step count in Apple Health.")
          return
        }

        UserDefaults.standard.set(true, forKey: self.enabledKey)
        UserDefaults.standard.set(false, forKey: self.pausedByUserKey)
        UserDefaults.standard.set(true, forKey: self.configuredKey)
        UserDefaults.standard.set(uid, forKey: self.uidKey)
        UserDefaults.standard.set(apiKey, forKey: self.apiKey)
        UserDefaults.standard.set(syncUrl, forKey: self.syncUrlKey)
        self.saveRefreshToken(refreshToken)
        let today = self.localDateString()
        let countKey = "\(self.stepsKey).\(today)"
        if UserDefaults.standard.object(forKey: countKey) == nil {
          UserDefaults.standard.set(max(0, initialSteps), forKey: countKey)
        }
        self.registerBackgroundObserver()
        self.queryTodaySteps { count in
          UserDefaults.standard.set(count, forKey: countKey)
          self.syncSteps(count, date: today, active: true) { _ in
            promise.resolve(self.status())
          }
        }
      }
    }

    AsyncFunction("stopTracking") { (promise: Promise) in
      let date = self.localDateString()
      let countKey = "\(self.stepsKey).\(date)"
      let count = UserDefaults.standard.integer(forKey: countKey)
      UserDefaults.standard.set(false, forKey: self.enabledKey)
      UserDefaults.standard.set(true, forKey: self.pausedByUserKey)
      self.removeBackgroundObserver()
      self.syncSteps(count, date: date, active: false) { _ in
        if let stepType = HKObjectType.quantityType(forIdentifier: .stepCount) {
          self.healthStore.disableBackgroundDelivery(for: stepType) { _, _ in
            promise.resolve(true)
          }
        } else {
          promise.resolve(true)
        }
      }
    }

    Function("getStatus") {
      return self.status()
    }
  }

  private func status() -> [String: Any] {
    let date = localDateString()
    let countKey = "\(stepsKey).\(date)"
    return [
      "tracking": UserDefaults.standard.bool(forKey: enabledKey),
      "pausedByUser": UserDefaults.standard.bool(forKey: pausedByUserKey),
      "configured": UserDefaults.standard.bool(forKey: configuredKey),
      "date": date,
      "steps": UserDefaults.standard.integer(forKey: countKey),
      "sensorAvailable": HKHealthStore.isHealthDataAvailable()
    ]
  }

  private func registerBackgroundObserver() {
    guard let stepType = HKObjectType.quantityType(forIdentifier: .stepCount), observerQuery == nil else { return }
    let query = HKObserverQuery(sampleType: stepType, predicate: nil) { [weak self] _, completion, _ in
      guard let self else {
        completion()
        return
      }
      self.refreshTodayAndSync(active: true) { _ in completion() }
    }
    observerQuery = query
    healthStore.execute(query)
    healthStore.enableBackgroundDelivery(for: stepType, frequency: .hourly) { _, _ in }
  }

  private func removeBackgroundObserver() {
    if let observerQuery {
      healthStore.stop(observerQuery)
      self.observerQuery = nil
    }
  }

  private func refreshTodayAndSync(active: Bool, completion: ((Int) -> Void)? = nil) {
    let date = localDateString()
    queryTodaySteps { count in
      UserDefaults.standard.set(count, forKey: "\(self.stepsKey).\(date)")
      self.syncSteps(count, date: date, active: active) { _ in completion?(count) }
    }
  }

  private func queryTodaySteps(completion: @escaping (Int) -> Void) {
    guard let stepType = HKObjectType.quantityType(forIdentifier: .stepCount) else {
      completion(0)
      return
    }
    let startOfDay = Calendar.current.startOfDay(for: Date())
    let predicate = HKQuery.predicateForSamples(withStart: startOfDay, end: Date(), options: .strictStartDate)
    let query = HKStatisticsQuery(quantityType: stepType, quantitySamplePredicate: predicate, options: .cumulativeSum) { _, statistics, _ in
      let count = Int(statistics?.sumQuantity()?.doubleValue(for: .count()).rounded() ?? 0)
      completion(max(0, min(300000, count)))
    }
    healthStore.execute(query)
  }

  private func syncSteps(_ steps: Int, date: String, active: Bool, completion: @escaping (Bool) -> Void) {
    guard let apiKey = UserDefaults.standard.string(forKey: apiKey),
          let syncUrl = UserDefaults.standard.string(forKey: syncUrlKey),
          let refreshToken = loadRefreshToken(),
          let refreshURL = URL(string: "https://securetoken.googleapis.com/v1/token?key=\(apiKey)") else {
      completion(false)
      return
    }

    var refreshRequest = URLRequest(url: refreshURL)
    refreshRequest.httpMethod = "POST"
    refreshRequest.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    let escapedToken = refreshToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? refreshToken
    refreshRequest.httpBody = "grant_type=refresh_token&refresh_token=\(escapedToken)".data(using: .utf8)
    URLSession.shared.dataTask(with: refreshRequest) { data, _, error in
      guard error == nil, let data,
            let tokenResponse = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let idToken = tokenResponse["id_token"] as? String else {
        completion(false)
        return
      }
      if let nextRefreshToken = tokenResponse["refresh_token"] as? String {
        self.saveRefreshToken(nextRefreshToken)
      }
      guard let url = URL(string: syncUrl) else {
        completion(false)
        return
      }
      var request = URLRequest(url: url)
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.setValue("Bearer \(idToken)", forHTTPHeaderField: "Authorization")
      let body: [String: Any] = ["data": ["date": date, "steps": steps, "trackerActive": active]]
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
      URLSession.shared.dataTask(with: request) { _, response, syncError in
        let status = (response as? HTTPURLResponse)?.statusCode ?? 500
        completion(syncError == nil && (200..<300).contains(status))
      }.resume()
    }.resume()
  }

  private func localDateString() -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date())
  }

  private func saveRefreshToken(_ token: String) {
    let data = Data(token.utf8)
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: refreshTokenKey
    ]
    SecItemDelete(query as CFDictionary)
    var insert = query
    insert[kSecValueData as String] = data
    insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(insert as CFDictionary, nil)
  }

  private func loadRefreshToken() -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: refreshTokenKey,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
          let data = item as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }
}
