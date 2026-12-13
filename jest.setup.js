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
