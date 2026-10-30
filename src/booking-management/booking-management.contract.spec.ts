import {
  bookingDirectAmendmentExample,
  bookingPreviewExample,
  guestBookingChangeExample,
} from './booking-management.examples';
import {
  BookingPreviewDto,
  GuestBookingChangeResponseDto,
  DirectBookingChangeDto,
} from './dto/booking-management.dto';

describe('booking-management contract examples', () => {
  it('keeps guest amendment choices aligned with the request DTO', () => {
    expect(BookingPreviewDto.schema.parse(bookingPreviewExample)).toEqual(
      bookingPreviewExample,
    );
  });

  it('keeps the staff amendment example aligned with the direct DTO', () => {
    expect(
      DirectBookingChangeDto.schema.parse(bookingDirectAmendmentExample),
    ).toEqual(bookingDirectAmendmentExample);
  });

  it('keeps the guest response example aligned with the response DTO', () => {
    expect(
      GuestBookingChangeResponseDto.schema.parse(guestBookingChangeExample),
    ).toEqual(guestBookingChangeExample);
  });
});
