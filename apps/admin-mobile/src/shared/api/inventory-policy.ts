import { useQuery } from '@tanstack/react-query';
import type { AdminCommerceSettings } from '../../entities/admin.types.js';
import { request } from './http-client.js';

export function useInventoryEnabled(): boolean {
  const { data } = useQuery({ queryKey: ['commerce-settings'], queryFn: () => request<AdminCommerceSettings>('/admin/commerce/settings') });
  return data?.business.inventoryEnabled === true;
}
