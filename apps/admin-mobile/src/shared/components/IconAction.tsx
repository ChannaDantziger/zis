import { ActionIcon, Tooltip } from '@mantine/core';
import type { ActionIconProps } from '@mantine/core';
import type { TablerIcon } from '@tabler/icons-react';
import type { ComponentPropsWithoutRef } from 'react';
import { Link } from 'react-router-dom';

type Props = Pick<ActionIconProps, 'variant' | 'color' | 'disabled' | 'loading' | 'mt' | 'mb' | 'radius' | 'className'> &
  Pick<ComponentPropsWithoutRef<'button'>, 'type' | 'form' | 'onClick' | 'aria-expanded' | 'aria-controls' | 'aria-pressed'> &
  { icon: TablerIcon; label: string; to?: string; tooltip?: string };

export function IconAction({ icon: Icon, label, to, tooltip = label, type = 'button', variant = 'light', onClick, ...props }: Props) {
  const graphic = <Icon size={20} aria-hidden="true" />;
  const common = { ...props, variant, 'aria-label': label };
  return <Tooltip label={tooltip} events={{ hover: true, focus: true, touch: false }}>
    {to ? <ActionIcon {...common} component={Link} to={to} size={44} aria-disabled={props.disabled || undefined}
      onClick={event => { if (props.disabled || props.loading) event.preventDefault(); }}>{graphic}</ActionIcon>
      : <ActionIcon {...common} type={type} onClick={onClick} size={44}>{graphic}</ActionIcon>}
  </Tooltip>;
}
