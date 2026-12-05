// ================================================================
// ЧАСТЬ 1. ПУБЛИЧНЫЕ ТИПЫ
// ================================================================

type ResourceId = string;
type UserId = string;
type ReservationId = string;
type Timestamp = number;
type ResourceType = 'role' | 'spotlight' | 'meeting-room' | 'workspace' | 'taxi' | string;

interface Resource {
  id: ResourceId;
  type: ResourceType;
  name: string;
  description?: string;
  metadata: Record<string, unknown>;
  isActive: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

interface User {
  id: UserId;
  email: string;
  name: string;
  permissions: string[];
  metadata: Record<string, unknown>;
}

interface TimeSlot {
  start: Timestamp;
  end: Timestamp;
}

interface RecurrenceRule {
  frequency: 'daily' | 'weekly' | 'monthly';
  interval: number;
  daysOfWeek?: number[];
  endDate?: Timestamp;
  occurrences?: number;
}

type ReservationStatus = 'pending' | 'confirmed' | 'active' | 'completed' | 'cancelled';
type ReservationPriority = 'low' | 'medium' | 'high' | 'critical';

interface Reservation {
  id: ReservationId;
  resourceId: ResourceId;
  userId: UserId;
  timeSlot: TimeSlot;
  recurrenceRule?: RecurrenceRule;
  status: ReservationStatus;
  priority: ReservationPriority;
  purpose: string;
  metadata: Record<string, unknown>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// Функциональные типы
type Result<T, E = Error> =
  | { success: true; value: T }
  | { success: false; error: E };

type Option<T> = T | null;
type Predicate<T> = (item: T) => boolean;
type Comparator<T> = (a: T, b: T) => number;
type UnaryFunction<T, R> = (arg: T) => R;
type BinaryFunction<T, U, R> = (arg1: T, arg2: U) => number extends 1 ? R : R;
type TernaryFunction<T, U, V, R> = (arg1: T, arg2: U, arg3: V) => R;

// События
type ReservationEventType =
  | 'reservation_created'
  | 'reservation_updated'
  | 'reservation_cancelled'
  | 'reservation_confirmed';

interface ReservationEvent {
  type: ReservationEventType;
  reservationId: ReservationId;
  userId: UserId;
  timestamp: Timestamp;
  metadata: Record<string, unknown>;
}

type ReservationEventHandler = (event: ReservationEvent) => void;
type Unsubscribe = () => void;

// Входные DTO (без служебных полей — их генерирует фасад)
type CreateResourceInput = Omit<Resource, 'id' | 'createdAt' | 'updatedAt'>;
type CreateUserInput = Omit<User, 'id'>;
type CreateReservationInput = Omit<Reservation, 'id' | 'createdAt' | 'updatedAt'>;

// ================================================================
// ЧАСТЬ 2. ПУБЛИЧНЫЙ ИНТЕРФЕЙС ФАСАДА
// ================================================================

interface ReservationSystem {
  // --- Ресурсы ---
  createResource(input: CreateResourceInput): Result<Resource>;
  updateResource(id: ResourceId, updates: Partial<Resource>): Result<Resource>;
  getResource(id: ResourceId): Option<Resource>;
  findResources(predicate: Predicate<Resource>): readonly Resource[];
  deleteResource(id: ResourceId): Result<void>;

  // --- Пользователи ---
  createUser(input: CreateUserInput): Result<User>;
  getUser(id: UserId): Option<User>;
  validateUserPermissions(userId: UserId, required: string[]): boolean;

  // --- Бронирования ---
  createReservation(input: CreateReservationInput): Result<Reservation>;
  updateReservationStatus(id: ReservationId, status: ReservationStatus): Result<Reservation>;
  cancelReservation(id: ReservationId): Result<Reservation>;
  findReservationsByResource(id: ResourceId, range?: TimeSlot): readonly Reservation[];
  findReservationsByUser(id: UserId, range?: TimeSlot): readonly Reservation[];
  findConflictingReservations(id: ResourceId, slot: TimeSlot): readonly Reservation[];
  checkAvailability(id: ResourceId, slot: TimeSlot): boolean;

  // --- События ---
  on(type: ReservationEventType, handler: ReservationEventHandler): Unsubscribe;

  // --- Интроспекция (только чтение) ---
  getAllResources(): readonly Resource[];
  getAllUsers(): readonly User[];
  getAllReservations(): readonly Reservation[];
}

// ================================================================
// ЧАСТЬ 3. ЧИСТЫЕ УТИЛИТЫ (без состояния — можно держать на уровне модуля)
// ================================================================

const generateId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 11);

const validateTimeSlot = (slot: TimeSlot): boolean =>
  slot.start < slot.end && slot.start > Date.now();

const validateResource = (r: CreateResourceInput): boolean =>
  !!r.name && !!r.type && r.isActive !== undefined;

const timeSlotsOverlap = (a: TimeSlot, b: TimeSlot): boolean =>
  a.start < b.end && a.end > b.start;

const compose = <T, U, V>(
  f: UnaryFunction<U, V>,
  g: UnaryFunction<T, U>
): UnaryFunction<T, V> => (x: T) => f(g(x));

const pipe = <T, U, V>(
  value: T,
  f: UnaryFunction<T, U>,
  g: UnaryFunction<U, V>
): V => g(f(value));

function curry<A, B, C>(f: BinaryFunction<A, B, C>): (a: A) => (b: B) => C;
function curry<A, B, C, D>(
  f: TernaryFunction<A, B, C, D>
): (a: A) => (b: B) => (c: C) => D;
function curry(f: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
  return function curried(...args: unknown[]): unknown {
    if (args.length >= f.length) return f(...args);
    return (...next: unknown[]) => curried(...args, ...next);
  };
}

// ================================================================
// ЧАСТЬ 4. ФАБРИКА ФАСАДА (всё состояние — в замыкании)
// ================================================================

const createReservationSystem = (): ReservationSystem => {
  // -------- Приватное изменяемое состояние --------
  let resourcesStore: readonly Resource[] = [];
  let usersStore: readonly User[] = [];
  let reservationsStore: readonly Reservation[] = [];
  let eventListeners: ReadonlyMap<ReservationEventType, readonly ReservationEventHandler[]> =
    new Map();

  // -------- Приватные хелперы (имеют доступ к state) --------

  const emitEvent = (event: ReservationEvent): void => {
    const listeners = eventListeners.get(event.type) ?? [];
    listeners.forEach(l => l(event));
  };

  const getResourceInternal = (id: ResourceId): Option<Resource> =>
    resourcesStore.find(r => r.id === id) ?? null;

  const getUserInternal = (id: UserId): Option<User> =>
    usersStore.find(u => u.id === id) ?? null;

  const findConflictingInternal = (
    resourceId: ResourceId,
    slot: TimeSlot
  ): readonly Reservation[] =>
    reservationsStore.filter(
      r =>
        r.resourceId === resourceId &&
        r.status !== 'cancelled' &&
        timeSlotsOverlap(slot, r.timeSlot)
    );

  const isSlotAvailableInternal = (resourceId: ResourceId, slot: TimeSlot): boolean =>
    findConflictingInternal(resourceId, slot).length === 0;

  // -------- Публичные методы (замыкаются над state) --------

  const createResource = (input: CreateResourceInput): Result<Resource> => {
    if (!validateResource(input)) {
      return { success: false, error: new Error('Invalid resource data') };
    }
    const resource: Resource = {
      ...input,
      id: generateId(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    resourcesStore = [...resourcesStore, resource];
    return { success: true, value: resource };
  };

  const updateResource = (
    id: ResourceId,
    updates: Partial<Resource>
  ): Result<Resource> => {
    const existing = getResourceInternal(id);
    if (!existing) return { success: false, error: new Error('Resource not found') };

    const updated: Resource = {
      ...existing,
      ...updates,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: Date.now()
    };
    resourcesStore = resourcesStore.map(r => (r.id === id ? updated : r));
    return { success: true, value: updated };
  };

  const getResource = (id: ResourceId): Option<Resource> => getResourceInternal(id);

  const findResources = (predicate: Predicate<Resource>): readonly Resource[] =>
    resourcesStore.filter(predicate);

  const deleteResource = (id: ResourceId): Result<void> => {
    if (!getResourceInternal(id)) {
      return { success: false, error: new Error('Resource not found') };
    }
    resourcesStore = resourcesStore.filter(r => r.id !== id);
    return { success: true, value: undefined };
  };

  const createUser = (input: CreateUserInput): Result<User> => {
    if (!input.email || !input.name) {
      return { success: false, error: new Error('Invalid user data') };
    }
    const user: User = { ...input, id: generateId() };
    usersStore = [...usersStore, user];
    return { success: true, value: user };
  };

  const getUser = (id: UserId): Option<User> => getUserInternal(id);

  const validateUserPermissions = (userId: UserId, required: string[]): boolean => {
    const user = getUserInternal(userId);
    return !!user && required.every(p => user.permissions.includes(p));
  };

  const createReservation = (input: CreateReservationInput): Result<Reservation> => {
    if (!validateTimeSlot(input.timeSlot)) {
      return { success: false, error: new Error('Invalid time slot') };
    }
    if (!getResourceInternal(input.resourceId)) {
      return { success: false, error: new Error('Resource not found') };
    }
    if (!getUserInternal(input.userId)) {
      return { success: false, error: new Error('User not found') };
    }
    if (!isSlotAvailableInternal(input.resourceId, input.timeSlot)) {
      return { success: false, error: new Error('Time slot not available') };
    }

    const reservation: Reservation = {
      ...input,
      id: generateId(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    reservationsStore = [...reservationsStore, reservation];

    emitEvent({
      type: 'reservation_created',
      reservationId: reservation.id,
      userId: reservation.userId,
      timestamp: Date.now(),
      metadata: { purpose: reservation.purpose }
    });

    return { success: true, value: reservation };
  };

  const updateReservationStatus = (
    id: ReservationId,
    status: ReservationStatus
  ): Result<Reservation> => {
    const existing = reservationsStore.find(r => r.id === id);
    if (!existing) return { success: false, error: new Error('Reservation not found') };

    const updated: Reservation = { ...existing, status, updatedAt: Date.now() };
    reservationsStore = reservationsStore.map(r => (r.id === id ? updated : r));

    const eventType: ReservationEventType =
      status === 'cancelled'
        ? 'reservation_cancelled'
        : status === 'confirmed'
          ? 'reservation_confirmed'
          : 'reservation_updated';

    emitEvent({
      type: eventType,
      reservationId: updated.id,
      userId: updated.userId,
      timestamp: Date.now(),
      metadata: { status }
    });

    return { success: true, value: updated };
  };

  const cancelReservation = (id: ReservationId): Result<Reservation> =>
    updateReservationStatus(id, 'cancelled');

  const findReservationsByResource = (
    id: ResourceId,
    range?: TimeSlot
  ): readonly Reservation[] => {
    const base = reservationsStore.filter(r => r.resourceId === id);
    if (!range) return base;
    return base.filter(
      r =>
        (r.timeSlot.start >= range.start && r.timeSlot.start <= range.end) ||
        (r.timeSlot.end >= range.start && r.timeSlot.end <= range.end)
    );
  };

  const findReservationsByUser = (
    id: UserId,
    range?: TimeSlot
  ): readonly Reservation[] => {
    const base = reservationsStore.filter(r => r.userId === id);
    if (!range) return base;
    return base.filter(
      r =>
        (r.timeSlot.start >= range.start && r.timeSlot.start <= range.end) ||
        (r.timeSlot.end >= range.start && r.timeSlot.end <= range.end)
    );
  };

  const findConflictingReservations = (
    id: ResourceId,
    slot: TimeSlot
  ): readonly Reservation[] => findConflictingInternal(id, slot);

  const checkAvailability = (id: ResourceId, slot: TimeSlot): boolean =>
    isSlotAvailableInternal(id, slot);

  const on = (
    type: ReservationEventType,
    handler: ReservationEventHandler
  ): Unsubscribe => {
    const current = eventListeners.get(type) ?? [];
    const next = new Map(eventListeners);
    next.set(type, [...current, handler]);
    eventListeners = next;

    return () => {
      const list = eventListeners.get(type) ?? [];
      const filtered = list.filter(h => h !== handler);
      const nextMap = new Map(eventListeners);
      if (filtered.length === 0) nextMap.delete(type);
      else nextMap.set(type, filtered);
      eventListeners = nextMap;
    };
  };

  const getAllResources = (): readonly Resource[] => resourcesStore;
  const getAllUsers = (): readonly User[] => usersStore;
  const getAllReservations = (): readonly Reservation[] => reservationsStore;

  // -------- Собираем фасад (объект заморожен) --------
  return Object.freeze({
    createResource,
    updateResource,
    getResource,
    findResources,
    deleteResource,
    createUser,
    getUser,
    validateUserPermissions,
    createReservation,
    updateReservationStatus,
    cancelReservation,
    findReservationsByResource,
    findReservationsByUser,
    findConflictingReservations,
    checkAvailability,
    on,
    getAllResources,
    getAllUsers,
    getAllReservations
  });
};

// ================================================================
// ЧАСТЬ 5. ПРИМЕР ИСПОЛЬЗОВАНИЯ
// ================================================================

const system = createReservationSystem();

console.log('=== Инициализация системы резервирования ===\n');

// 1. Ресурсы
const room = system.createResource({
  type: 'meeting-room',
  name: 'Конференц-зал A',
  description: 'Большой конференц-зал с проектором',
  metadata: { capacity: 20, hasProjector: true },
  isActive: true
});

const projector = system.createResource({
  type: 'spotlight',
  name: 'Проектор Epson',
  metadata: { lumens: 3000, resolution: '1920x1080' },
  isActive: true
});

if (room.success) console.log('✅ Создан ресурс:', room.value.name);
if (projector.success) console.log('✅ Создан ресурс:', projector.value.name);

// 2. Пользователь
const user = system.createUser({
  email: 'alex@example.com',
  name: 'Александр Петров',
  permissions: ['create_reservation', 'view_reservations'],
  metadata: { department: 'IT' }
});

if (user.success) console.log('\n✅ Создан пользователь:', user.value.name);

// 3. Подписка на события
const unsubscribe = system.on('reservation_created', e => {
  console.log(`\n🔔 Событие: создано резервирование ${e.reservationId}`);
});

// 4. Создание брони
if (room.success && user.success) {
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  const booking = system.createReservation({
    resourceId: room.value.id,
    userId: user.value.id,
    timeSlot: {
      start: tomorrow + 9 * 60 * 60 * 1000,
      end: tomorrow + 11 * 60 * 60 * 1000
    },
    status: 'confirmed',
    priority: 'medium',
    purpose: 'Еженедельное совещание отдела',
    metadata: { attendees: 15 }
  });

  if (booking.success) {
    console.log('\n✅ Создано резервирование:', {
      ресурс: system.getResource(booking.value.resourceId)?.name,
      пользователь: system.getUser(booking.value.userId)?.name,
      время: new Date(booking.value.timeSlot.start).toLocaleString()
    });
  }
}

// 5. Проверка доступности
if (room.success) {
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  const free = system.checkAvailability(room.value.id, {
    start: tomorrow + 14 * 60 * 60 * 1000,
    end: tomorrow + 15 * 60 * 60 * 1000
  });
  console.log(`\n📊 14:00–15:00: ${free ? '✅ Доступен' : '❌ Занят'}`);
}

// 6. Каррирование через фасад
if (room.success && user.success) {
  const bookRoom = curry(
    (resourceId: ResourceId, userId: UserId, purpose: string): Result<Reservation> => {
      const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
      return system.createReservation({
        resourceId,
        userId,
        timeSlot: { start: tomorrow + 16 * 60 * 60 * 1000, end: tomorrow + 17 * 60 * 60 * 1000 },
        status: 'pending',
        priority: 'low',
        purpose,
        metadata: {}
      });
    }
  );

  const result = bookRoom(room.value.id)(user.value.id)('Обсуждение проекта');
  console.log(`\n🗓 Каррированная бронь: ${result.success ? '✅ создана' : '❌ ' + result.error.message}`);
}

// 7. Статистика
console.log('\n📊 === Статистика ===');
console.log('Ресурсов:', system.getAllResources().length);
console.log('Пользователей:', system.getAllUsers().length);
console.log('Резервирований:', system.getAllReservations().length);

// 8. Второй изолированный инстанс — отдельная «песочница» (для тестов)
const testSystem = createReservationSystem();
console.log('\n🧪 testSystem ресурсов:', testSystem.getAllResources().length); // 0
console.log('🧪 system ресурсов:', system.getAllResources().length);          // 2

unsubscribe();
console.log('\n🚀 Система готова.');