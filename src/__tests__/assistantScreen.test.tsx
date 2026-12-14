import type { ComponentProps } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer, type ReactTestRendererNode } from 'react-test-renderer';

import { AssistantScreen } from '../presentation/screens/student/AssistantScreen';
import { useBookingStore } from '../presentation/store/useBookingStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../services/notifications', () => ({
  scheduleCheckInReminder: jest.fn(async () => 'notification-1'),
  cancelReminder: jest.fn(async () => undefined),
}));

// Monday 12 Oct 2026, 07:00: "chiều mai" is Tuesday afternoon.
const NOW = new Date(2026, 9, 12, 7, 0);

function collectText(node: ReactTestRendererNode | ReactTestRendererNode[] | null): string {
  if (node === null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

const pressables = (renderer: ReactTestRenderer, label: string | RegExp): ReactTestInstance[] =>
  renderer.root.findAll(
    (node) =>
      typeof node.props.onPress === 'function' &&
      typeof node.props.accessibilityLabel === 'string' &&
      (typeof label === 'string' ? node.props.accessibilityLabel === label : label.test(node.props.accessibilityLabel)),
  );

const press = async (node: ReactTestInstance) => act(async () => node.props.onPress());

const navigation = { navigate: jest.fn() };
const props = { navigation, route: { key: 'test', name: 'Assistant', params: undefined } } as unknown as ComponentProps<typeof AssistantScreen>;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  useBookingStore.setState({ bookings: [], session: { userId: 'user-student' } });
});

afterEach(() => jest.useRealTimers());

describe('AssistantScreen (offline rule baseline)', () => {
  it('turns a typed command into room suggestions and books one after confirmation', async () => {
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<AssistantScreen {...props} />);
    });
    // No AI service in tests: the screen says so and hides the microphone.
    expect(collectText(renderer.toJSON())).toContain('Chế độ ngoại tuyến');
    expect(pressables(renderer, 'Nói yêu cầu')).toHaveLength(0);

    await press(pressables(renderer, /^Đặt phòng 6 người chiều mai/)[0]);
    const output = collectText(renderer.toJSON());
    expect(output).toContain('Mình hiểu là');
    expect(output).toContain('6 người');
    expect(output).toContain('14:00 – 16:00');
    expect(output).toContain('Xếp hạng phòng (từ khoá)');

    const bookButtons = pressables(renderer, 'Đặt phòng này');
    expect(bookButtons.length).toBeGreaterThan(0);
    await press(bookButtons[0]);
    await press(pressables(renderer, 'Xác nhận đặt')[0]);

    expect(collectText(renderer.toJSON())).toMatch(/Đã đặt [A-Z]-\d{3}, 14:00 – 16:00/);
    const booked = useBookingStore.getState().bookings;
    expect(booked).toHaveLength(1);
    expect(booked[0]).toMatchObject({ userId: 'user-student', dateKey: '2026-10-13', startMinutes: 14 * 60, endMinutes: 16 * 60 });

    await act(async () => renderer.unmount());
  });
});
