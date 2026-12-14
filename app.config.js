const sms = process.env.COSMOS_SMS === '1';

module.exports = {
  expo: {
    name: sms ? 'Cosmos SMS' : 'Cosmos',
    slug: 'cosmos-ledger',
    version: '0.1.0',
    platforms: ['android'],
    icon: './assets/cosmos-icon.png',
    android: {
      package: sms ? 'app.cosmos.ledger.sms' : 'app.cosmos.ledger',
      allowBackup: false,
      softwareKeyboardLayoutMode: 'resize',
      adaptiveIcon: {
        foregroundImage: './assets/cosmos-adaptive.png',
        backgroundColor: '#143D33',
      },
      blockedPermissions: [
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.VIBRATE',
        ...(sms ? [] : ['android.permission.READ_SMS', 'android.permission.RECEIVE_SMS']),
      ],
      permissions: sms ? ['android.permission.READ_SMS', 'android.permission.RECEIVE_SMS'] : [],
    },
    plugins: ['./plugins/withCapture'],
  },
};
