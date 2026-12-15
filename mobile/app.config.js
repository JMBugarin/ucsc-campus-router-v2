// EXPO_PUBLIC_TRANSIT_URL: base URL of classmap-transit, for departures and room feedback. Unset hides both.
// EXPO_PUBLIC_ACTIVITY_URL: the weekly-count endpoint (Flutter's ACTIVITY_URL). Unset hides the switch.
module.exports = ({ config }) => {
  const development = process.env.APP_VARIANT === 'development';
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ...(development ? [['expo-dev-client', { addGeneratedScheme: false }]] : []),
    ],
  };
};
