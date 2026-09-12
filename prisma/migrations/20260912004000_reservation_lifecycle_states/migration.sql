-- Commit enum additions before constraints in the following migration use them.
ALTER TYPE "ReservationStatus" ADD VALUE 'CHECKED_IN';
ALTER TYPE "ReservationStatus" ADD VALUE 'CHECKED_OUT';
