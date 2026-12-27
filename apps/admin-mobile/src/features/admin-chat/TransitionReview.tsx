import { IconAction } from '../../shared/components/IconAction.js';
import { IconCheck } from '@tabler/icons-react';
import { useState } from 'react';
import { Alert, Modal, Stack, Text } from '@mantine/core';
import type { OrderDetails, OrderStatus } from '../../entities/admin.types.js';
import { statusLabels } from '../../shared/components/OrderStatusBadge.js';
import { PackageCountDialog } from '../home/PackageCountDialog.js';
import { minimumPackageCount } from '../home/package-count.js';

export function TransitionReview({order,target,count,busy,error,onClose,onConfirm}:{
  order:OrderDetails;target:OrderStatus;count?:number;busy:boolean;error?:string;onClose:()=>void;onConfirm:(version:string,count?:number)=>void
}){
  const [version]=useState(order.version);
  const allowed=version===order.version&&order.allowedNextStatuses.includes(target);
  const label='אישור העברת הזמנה '+order.orderNumber+' למצב '+(statusLabels[target]??'לא מוכר');
  if(allowed&&(target==='packed'||target==='in_transit'))return <PackageCountDialog initialCount={count??order.packageCount} minimumCount={minimumPackageCount(order)} targetLabel={label} pending={busy} error={error} onClose={onClose} onConfirm={n=>onConfirm(version,n)}/>;
  return <Modal closeButtonProps={{ 'aria-label': 'סגירת החלון', title: 'סגירת החלון' }} opened title="מעבר הזמנה" onClose={onClose}><Stack><Text>{order.orderNumber} · {statusLabels[order.status]} ← {statusLabels[target]}</Text>
    {error&&<Alert>{error}</Alert>}{allowed?<IconAction icon={IconCheck} label={label} variant="filled" loading={busy} onClick={()=>onConfirm(version)} />:<Alert>המעבר אינו זמין במצב הנוכחי של ההזמנה.</Alert>}
  </Stack></Modal>;
}
