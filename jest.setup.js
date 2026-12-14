// @shopify/flash-list v2's bundled jestSetup references an unexported RecyclerView symbol
// and checks New Architecture globals absent in jest-expo. Delegate to FlatList in tests
// so list items, headers, separators and empty states render synchronously.
jest.mock('@shopify/flash-list', () => {
  const React = require('react');
  const { FlatList } = require('react-native');

  const FlashList = React.forwardRef((props, ref) =>
    React.createElement(FlatList, { ...props, ref }),
  );
  FlashList.displayName = 'FlashList';

  return { FlashList };
});

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addEventListener: jest.fn(() => () => undefined),
}));

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text, Pressable, ScrollView, Image } = require('react-native');

  const createAnimatedComponent = (Component) =>
    React.forwardRef((props, ref) => React.createElement(Component, { ...props, ref }));

  return {
    __esModule: true,
    default: {
      View,
      Text,
      Pressable,
      ScrollView,
      Image,
      createAnimatedComponent,
    },
    View,
    Text,
    Pressable,
    ScrollView,
    Image,
    createAnimatedComponent,
    useSharedValue: (initial) => {
      const sv = {
        value: initial,
        get: () => sv.value,
        set: (next) => {
          sv.value = typeof next === 'function' ? next(sv.value) : next;
        },
      };
      return sv;
    },
    useAnimatedStyle: (updater) => updater(),
    withSpring: (toValue) => toValue,
    withTiming: (toValue) => toValue,
    FadeIn: { duration: () => ({}) },
    FadeInDown: { duration: () => ({}) },
    Layout: {},
  };
});

jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  captureException: jest.fn(),
  wrap: (component) => component,
}));

// expo-audio's recorder is a native SharedObject absent under jest-expo; tests never record.
jest.mock('expo-audio', () => ({
  AudioQuality: { MIN: 0, LOW: 32, MEDIUM: 64, HIGH: 96, MAX: 127 },
  IOSOutputFormat: { LINEARPCM: 'lpcm', MPEG4AAC: 'aac ' },
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false, status: 'denied', canAskAgain: true, expires: 'never' })),
  setAudioModeAsync: jest.fn(async () => undefined),
  useAudioRecorder: jest.fn(() => ({
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(),
    stop: jest.fn(async () => undefined),
    uri: null,
  })),
}));

// expo-notifications SDK 58 registers a native EventEmitter subscription inside setNotificationHandler
// whose auto-mock under jest-expo lacks `.remove()`.
jest.mock('expo-notifications', () => ({
  AndroidImportance: { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  scheduleNotificationAsync: jest.fn(async () => 'notif-mock'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[mock]' })),
}));
