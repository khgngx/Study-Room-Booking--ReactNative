import { dateFromKey } from './time';
import type { Booking, Room } from './types';

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Generates an RFC 5545 `.ics` iCalendar document for a room booking so students
 * can import it into Apple Calendar, Google Calendar, or Outlook.
 */
export function bookingToIcs(booking: Booking, room?: Pick<Room, 'code' | 'name' | 'building' | 'floor'>): string {
  const start = dateFromKey(booking.dateKey, booking.startMinutes);
  const end = dateFromKey(booking.dateKey, booking.endMinutes);
  const stamp = new Date(booking.createdAt || Date.now());

  const summary = room ? `VKU ${room.code} · ${room.name}` : `VKU Study Room (${booking.code})`;
  const location = room ? `VKU Toà ${room.building}, Tầng ${room.floor}, Phòng ${room.code}` : 'VKU Campus';
  const groupLine =
    booking.groupMembers && booking.groupMembers.length > 0
      ? `\nThành viên nhóm: ${booking.groupMembers.join(', ')}`
      : '';
  const description = `Mã check-in: ${booking.code}${groupLine}`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VKU Study Rooms//Booking Calendar//VI',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(booking.id)}@vku-study-rooms`,
    `DTSTAMP:${formatUtcTimestamp(stamp)}`,
    `DTSTART:${formatUtcTimestamp(start)}`,
    `DTEND:${formatUtcTimestamp(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}
