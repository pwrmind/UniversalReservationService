// ================================================================
// ПРИЛОЖЕНИЕ: начальная выдача данных (демо-каталог и пользователи)
// ================================================================

import type { ReservationSystem } from './contracts.ts';
import { Permissions } from '../domain/types.ts';

export const seedDemoData = (system: ReservationSystem): void => {
  const admin = system.createUser({
    email: 'admin@example.com',
    name: 'Ada Admin',
    permissions: [
      Permissions.ManageResources,
      Permissions.ManageUsers,
      Permissions.CreateReservation,
      Permissions.CancelReservation,
      Permissions.ViewReservations
    ]
  });
  const guest = system.createUser({
    email: 'guest@example.com',
    name: 'Grace Guest',
    permissions: [Permissions.CreateReservation, Permissions.CancelReservation, Permissions.ViewReservations]
  });
  if (!admin.success || !guest.success) return;

  system.createResource({ type: 'meeting-room', name: 'Room 42', isActive: true, metadata: { floor: 4 } });
  system.createResource({ type: 'workspace', name: 'Desk A1', isActive: true, metadata: {} });
  system.createResource({ type: 'taxi', name: 'Taxi #7', isActive: false, metadata: {} });
};