import { useEffect, useRef } from 'react';
import { performanceEnabled, round } from '../../shared/api/performance.js';

type Panel = 'orders' | 'production' | 'cities' | 'tasks' | 'notifications';
type Panels = Record<Panel, boolean>;

// Time from screen mount to the first committed data for each panel; not a browser paint metric.
export function useHomePerformance(ready: Panels) {
  const trace = useRef<{ start: number; logged: Set<Panel>; initiallyReady: Panels } | null>(null);
  if (!trace.current && performanceEnabled()) {
    trace.current = { start: performance.now(), logged: new Set(), initiallyReady: { ...ready } };
  }
  useEffect(() => {
    const state = trace.current;
    if (!state) return;
    for (const panel of Object.keys(ready) as Panel[]) {
      if (!ready[panel] || state.logged.has(panel)) continue;
      state.logged.add(panel);
      console.info('[zis-performance]', { event: 'home-panel-commit', panel,
        elapsedMs: round(performance.now() - state.start), dataReadyAtMount: state.initiallyReady[panel] });
    }
  }, [ready.orders, ready.production, ready.cities, ready.tasks, ready.notifications]);
}
