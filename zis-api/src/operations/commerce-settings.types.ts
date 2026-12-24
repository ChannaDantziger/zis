export interface AdminShippingZone {
  shippingZoneId: string;
  name: string;
  city: string;
  neighborhood: string | null;
  dispatchTime: string | null;
  isActive: boolean;
}

export interface AdminShippingRule {
  shippingRuleId: string;
  shippingZoneId: string;
  basePrice: string;
  sizeFromSets: number;
  sizeToSets: number | null;
  sizeSurcharge: string;
  timeSurcharge: string;
  urgencySurcharge: string;
  isActive: boolean;
}

export interface AdminStoreClosure {
  storeClosureId: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  isActive: boolean;
}

export interface AdminBusinessSettings {
  inventoryEnabled?: boolean;
  orderSupportPhone: string | null;
  orderSupportEmail: string | null;
  orderSupportWhatsapp: string | null;
  storeOpen: boolean;
  lockMode: 'open' | 'closed' | 'scheduled';
  lockMessage: string | null;
  minimumProductSubtotal: string;
  maxAdvanceDays: number | null;
  dispatchTime: string | null;
  sameDayCutoffTime: string;
  workingDays: string[];
  businessTimezone: string;
  blockHolidayEves: boolean;
  deliveryCalendarCountry: string;
  orderPreparationStatus: string;
}

export interface AdminCommerceSettings {
  business: AdminBusinessSettings;
  shippingZones: AdminShippingZone[];
  shippingRules: AdminShippingRule[];
  closures: AdminStoreClosure[];
}

export interface UpdateBusinessSettingsInput {
  orderSupportPhone?: string | null;
  orderSupportEmail?: string | null;
  orderSupportWhatsapp?: string | null;
  storeOpen?: boolean;
  lockMode?: 'open' | 'closed' | 'scheduled';
  lockMessage?: string | null;
  minimumProductSubtotal?: string;
  maxAdvanceDays?: number;
  dispatchTime?: string | null;
  sameDayCutoffTime?: string;
  workingDays?: string[];
  businessTimezone?: string;
  blockHolidayEves?: boolean;
  deliveryCalendarCountry?: string;
  orderPreparationStatus?: string;
}

export interface CreateShippingZoneInput {
  name: string;
  city: string;
  basePrice: string;
  neighborhood: string | null;
  dispatchTime: string | null;
  isActive: boolean;
}

export interface UpdateShippingZoneInput extends Partial<CreateShippingZoneInput> {
  shippingZoneId: string;
}

export interface CreateShippingRuleInput {
  shippingZoneId: string;
  basePrice: string;
  sizeFromSets: number;
  sizeToSets: number | null;
  sizeSurcharge: string;
  timeSurcharge: string;
  urgencySurcharge: string;
  isActive: boolean;
}

export interface UpdateShippingRuleInput extends Partial<CreateShippingRuleInput> {
  shippingRuleId: string;
}

export interface CreateStoreClosureInput {
  startsAt: string;
  endsAt: string;
  reason: string | null;
  isActive: boolean;
}

export interface UpdateStoreClosureInput extends Partial<CreateStoreClosureInput> {
  storeClosureId: string;
}

export interface CommerceSettingsRepository {
  getShellSettings(): Promise<{ orderSupportConfigured: boolean; inventoryEnabled?: boolean }>;
  getSettings(): Promise<AdminCommerceSettings>;
  updateBusinessSettings(input: UpdateBusinessSettingsInput, adminUserId: string): Promise<AdminBusinessSettings>;
  createShippingZone(input: CreateShippingZoneInput, adminUserId: string): Promise<AdminShippingZone>;
  updateShippingZone(input: UpdateShippingZoneInput, adminUserId: string): Promise<AdminShippingZone>;
  createShippingRule(input: CreateShippingRuleInput, adminUserId: string): Promise<AdminShippingRule>;
  updateShippingRule(input: UpdateShippingRuleInput, adminUserId: string): Promise<AdminShippingRule>;
  createClosure(input: CreateStoreClosureInput, adminUserId: string): Promise<AdminStoreClosure>;
  updateClosure(input: UpdateStoreClosureInput, adminUserId: string): Promise<AdminStoreClosure>;
}

export type CommerceSettingsService = CommerceSettingsRepository;
