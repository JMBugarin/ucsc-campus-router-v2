// Hermes leaves the named groups out of matchAll. Node does too here, so a test fails where the phone would.
const { matchAll } = String.prototype;
String.prototype.matchAll = function* (pattern) {
  for (const match of matchAll.call(this, pattern)) {
    delete match.groups;
    yield match;
  }
};

// There is no second runtime in Node for the gestures to install themselves in.
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () => ({ installUIRuntimeBindings() {} }));
