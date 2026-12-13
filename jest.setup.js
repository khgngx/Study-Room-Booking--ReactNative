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
