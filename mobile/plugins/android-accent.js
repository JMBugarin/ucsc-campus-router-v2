const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

const { Colors, Styles } = AndroidConfig;

/**
 * The accent of Android's own dialogs, such as the date and time pickers. Without it they are teal. The light one is
 * darker than the app's, because Android writes the year and AM or PM on it in white at 70%.
 */
module.exports = (config, { light, dark }) => {
  const color = (value) => (mod) => {
    mod.modResults = Colors.assignColorValue(mod.modResults, { name: 'colorAccent', value });
    return mod;
  };
  return withAndroidStyles(withAndroidColorsNight(withAndroidColors(config, color(light)), color(dark)), (mod) => {
    mod.modResults = Styles.assignStylesValue(mod.modResults, {
      add: true,
      parent: Styles.getAppThemeGroup(),
      name: 'colorAccent',
      value: '@color/colorAccent',
    });
    return mod;
  });
};
