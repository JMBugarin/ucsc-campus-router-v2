/** A phone where the student has not allowed the location. */
export const Accuracy = { Balanced: 3, High: 4 };
export const getForegroundPermissionsAsync = async () => ({ granted: false });
export const requestForegroundPermissionsAsync = getForegroundPermissionsAsync;
export const watchPositionAsync = async () => ({ remove() {} });
