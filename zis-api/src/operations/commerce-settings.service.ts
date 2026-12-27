import type { CommerceSettingsRepository, CommerceSettingsService } from './commerce-settings.types.js';

export function createCommerceSettingsService(repository: CommerceSettingsRepository, inventoryEnabled = true): CommerceSettingsService {
  return {
    getShellSettings: async () => ({ ...await repository.getShellSettings(), inventoryEnabled }),
    getSettings: async () => {
      const settings = await repository.getSettings();
      return { ...settings, business: { ...settings.business, inventoryEnabled } };
    },
    updateBusinessSettings: async (input, adminUserId) => ({ ...await repository.updateBusinessSettings(input, adminUserId), inventoryEnabled }),
    createShippingZone: (input, adminUserId) => repository.createShippingZone(input, adminUserId),
    updateShippingZone: (input, adminUserId) => repository.updateShippingZone(input, adminUserId),
    createShippingRule: (input, adminUserId) => repository.createShippingRule(input, adminUserId),
    updateShippingRule: (input, adminUserId) => repository.updateShippingRule(input, adminUserId),
    createClosure: (input, adminUserId) => repository.createClosure(input, adminUserId),
    updateClosure: (input, adminUserId) => repository.updateClosure(input, adminUserId),
  };
}
