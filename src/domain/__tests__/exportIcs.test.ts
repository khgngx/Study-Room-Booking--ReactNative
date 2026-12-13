import { bookingToIcs } from '../exportIcs';
import type { Booking } from '../types';

describe('bookingToIcs', () => {
  it('generates a valid RFC 5545 VCALENDAR event with room, check-in code and group members', () => {
    const booking: Booking = {
      id: 'booking-ics-1',
      code: 'ICS123',
      roomId: 'room-1',
      userId: 'student-1',
      dateKey: '2026-12-20',
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed',
      createdAt: Date.UTC(2026, 11, 14, 1, 0, 0),
      groupMembers: ['23IT002', '23IT003'],
    };

    const ics = bookingToIcs(booking, {
      code: 'A-101',
      name: 'Phòng học nhóm 1, tầng 1',
      building: 'A',
      floor: 1,
    });

    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('BEGIN:VEVENT\r\n');
    expect(ics).toContain('UID:booking-ics-1@vku-study-rooms\r\n');
    expect(ics).toContain('SUMMARY:VKU A-101 · Phòng học nhóm 1\\, tầng 1\r\n');
    expect(ics).toContain('DESCRIPTION:Mã check-in: ICS123\\nThành viên nhóm: 23IT002\\, 23IT003\r\n');
    expect(ics).toContain('END:VEVENT\r\nEND:VCALENDAR\r\n');
  });
});
