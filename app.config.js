// Dynamic Expo config layered on top of app.json.
//
//  EXPO_BASE_URL          sub-path for GitHub Pages, e.g. "/sparc-ledger" (set by the deploy workflow)
//  GOOGLE_IOS_URL_SCHEME  only needed for an iOS build; Android ignores it
//
// The Google Sign-In plugin is added with options on purpose: without options
// it switches to "Firebase mode" and the Android build would demand a
// google-services.json file we don't use.
module.exports = ({ config }) => {
  const baseUrl = process.env.EXPO_BASE_URL || '';
  const iosUrlScheme = process.env.GOOGLE_IOS_URL_SCHEME || 'com.googleusercontent.apps.ios-not-configured';

  return {
    ...config,
    plugins: [...(config.plugins || []), ['@react-native-google-signin/google-signin', { iosUrlScheme }]],
    experiments: {
      ...(config.experiments || {}),
      ...(baseUrl ? { baseUrl } : {}),
    },
  };
};
