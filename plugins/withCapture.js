const path = require('node:path');
const {
  withAndroidManifest, withDangerousMod, withGradleProperties, AndroidConfig,
} = require('expo/config-plugins');

module.exports = function withCapture(config) {
  config = withGradleProperties(config, config => {
    config.modResults = config.modResults.filter(
      item => item.type !== 'property' || item.key !== 'android.minSdkVersion',
    );
    config.modResults.push({ type: 'property', key: 'android.minSdkVersion', value: '31' });
    return config;
  });
  config = withDangerousMod(config, ['android', async config => {
    // Metro needs network access in debug builds. Keep it out of release builds.
    const debugPath = path.join(config.modRequest.platformProjectRoot, 'app/src/debug/AndroidManifest.xml');
    const debug = await AndroidConfig.Manifest.readAndroidManifestAsync(debugPath);
    debug.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    debug.manifest['uses-permission'] = (debug.manifest['uses-permission'] ?? []).filter(
      permission => permission.$['android:name'] !== 'android.permission.INTERNET',
    );
    debug.manifest['uses-permission'].push({
      $: { 'android:name': 'android.permission.INTERNET', 'tools:node': 'replace' },
    });
    await AndroidConfig.Manifest.writeAndroidManifestAsync(debugPath, debug);
    return config;
  }]);
  return withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    app.$['android:allowBackup'] = 'false';
    app.$['android:fullBackupContent'] = '@xml/cosmos_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/cosmos_data_rules';

    manifest['uses-permission'] ??= [];
    manifest['uses-permission'] = manifest['uses-permission'].filter(
      permission => permission.$['android:name'] !== 'android.permission.INTERNET',
    );
    manifest['uses-permission'].push({
      $: { 'android:name': 'android.permission.INTERNET', 'tools:node': 'remove' },
    });

    const receiverName = 'expo.modules.upicapture.UpiSmsReceiver';
    app.receiver = (app.receiver ?? []).filter(item => item.$['android:name'] !== receiverName);
    if (process.env.COSMOS_SMS === '1') {
      app.receiver.push({
        $: {
          'android:name': receiverName,
          'android:exported': 'true',
          'android:permission': 'android.permission.BROADCAST_SMS',
        },
        'intent-filter': [{
          action: [{ $: { 'android:name': 'android.provider.Telephony.SMS_RECEIVED' } }],
        }],
      });
    }
    return config;
  });
};
