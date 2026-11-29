const {
  withEntitlementsPlist,
  withInfoPlist,
} = require('expo/config-plugins');

const withStepTracker = (config) => {
  config = withInfoPlist(config, (next) => {
    next.modResults.NSHealthShareUsageDescription =
      'AfzyFit reads your step total so it can sync to your dashboard.';
    const modes = next.modResults.UIBackgroundModes ?? [];
    if (!modes.includes('healthkit')) next.modResults.UIBackgroundModes = [...modes, 'healthkit'];
    return next;
  });

  return withEntitlementsPlist(config, (next) => {
    next.modResults['com.apple.developer.healthkit'] = true;
    next.modResults['com.apple.developer.healthkit.background-delivery'] = true;
    return next;
  });
};

module.exports = withStepTracker;
