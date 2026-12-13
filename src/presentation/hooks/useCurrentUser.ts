import type { User } from '../../domain/types';
import { useAccountStore } from '../store/useAccountStore';
import { useBookingStore } from '../store/useBookingStore';

export function useCurrentUser(): User | undefined {
  const userId = useBookingStore((state) => state.session?.userId);
  return useAccountStore((state) => state.users.find((user) => user.id === userId));
}
