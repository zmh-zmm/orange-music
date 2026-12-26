import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { RadarChart, HeatmapChart } from 'echarts/charts';
import {
  TooltipComponent,
  RadarComponent,
  CalendarComponent,
  VisualMapComponent,
} from 'echarts/components';

let registered = false;

export function ensureEchartsRegistered(): void {
  if (registered) return;
  use([
    CanvasRenderer,
    RadarChart,
    HeatmapChart,
    TooltipComponent,
    RadarComponent,
    CalendarComponent,
    VisualMapComponent,
  ]);
  registered = true;
}
