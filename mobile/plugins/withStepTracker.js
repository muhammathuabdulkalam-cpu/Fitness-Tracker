const {
  withEntitlementsPlist,
  withInfoPlist,
} = require('expo/config-plugins');

const withStepTracker = (config) => {
  config = withInfoPlist(config, (next) => {
    next.modResults.NSHealthShareUsageDescription ??=
      'AfzyFit reads your steps while tracking is on and syncs them to your dashboard.';
    return next;
  });

  return withEntitlementsPlist(config, (next) => {
    next.modResults['com.apple.developer.healthkit'] = true;
    next.modResults['com.apple.developer.healthkit.background-delivery'] = true;
    return next;
  });
};

module.exports = withStepTracker;
