import { useQuery } from '@tanstack/react-query';
import { request } from './http-client.js';

export function useShellSettings() {
  return useQuery({ queryKey: ['commerce-settings', 'shell'],
    queryFn: () => request<{ inventoryEnabled: boolean; orderSupportConfigured: boolean }>('/admin/commerce/shell-settings') });
}

export function useInventoryEnabled(): boolean {
  return useShellSettings().data?.inventoryEnabled === true;
}
