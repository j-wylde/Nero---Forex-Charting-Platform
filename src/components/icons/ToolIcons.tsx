/**
 * The app's own drawing tool icons, on a 28px grid. Small rings mark the points
 * a tool is placed with.
 */
import type { ReactNode, SVGProps } from 'react';
import type { CursorMode, DrawingType } from '@/lib/drawings/model';

type Props = SVGProps<SVGSVGElement> & { size?: number };

const icon = (children: ReactNode) =>
  function Icon({ size = 28, ...rest }: Props) {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={1.4}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false" {...rest}>
        {children}
      </svg>
    );
  };

const ring = (cx: number, cy: number) => <circle cx={cx} cy={cy} r={2.2} />;

export const CURSOR_ICONS: Record<CursorMode, (props: Props) => ReactNode> = {
  cross: icon(<path d="M14 3v8M14 17v8M3 14h8M17 14h8" />),
  arrow: icon(<path d="M9 5l12 10.5-6 .6 3.4 6.4-2.9 1.5-3.3-6.5-3.2 4.2z" />),
  eraser: icon(<path d="M11.5 22L5 15.5 16.5 4l7.5 7.5L13.5 22zM10.5 10l7.5 7.5M11.5 22H24" />),
};

export const TOOL_ICONS: Record<DrawingType, (props: Props) => ReactNode> = {
  trend: icon(<>{ring(6, 22)}{ring(22, 6)}<path d="M7.7 20.3L20.3 7.7" /></>),
  ray: icon(<>{ring(6, 22)}{ring(15, 13)}<path d="M7.7 20.3l5.6-5.6M16.7 11.3L24 4" /></>),
  info: icon(<>{ring(6, 20)}{ring(19, 7)}<path d="M7.7 18.3l9.6-9.6" /><rect x={14.5} y={16.5} width={10} height={8} rx={1} /><path d="M17 19.5h5M17 21.8h3" /></>),
  extended: icon(<>{ring(10, 18)}{ring(18, 10)}<path d="M3.5 24.5l4.8-4.8M11.7 16.3l4.6-4.6M19.7 8.3l4.8-4.8" /></>),
  angle: icon(<>{ring(6, 21)}{ring(20, 7)}<path d="M7.7 19.3L18.3 8.7M8.5 21H25M16 21a10 10 0 0 0-2.9-7.1" /></>),
  hline: icon(<>{ring(14, 14)}<path d="M3 14h8.5M16.5 14H25" /></>),
  hray: icon(<>{ring(7, 14)}<path d="M9.5 14H25" /></>),
  vline: icon(<>{ring(14, 14)}<path d="M14 3v8.5M14 16.5V25" /></>),
  cross: icon(<>{ring(14, 14)}<path d="M3 14h8.5M16.5 14H25M14 3v8.5M14 16.5V25" /></>),
  arrow: icon(<><path d="M6 22L21 7" /><path d="M12.5 6.5h9v9" /></>),
  channel: icon(<>{ring(6, 17)}{ring(17, 6)}{ring(11, 23)}<path d="M7.7 15.3l7.6-7.6M12.7 21.3L24 10" /></>),
  fib: icon(<>{ring(8, 22.5)}{ring(20, 5.5)}<path d="M3 5.5h14.5M22.5 5.5H25M3 11h22M3 16.8h22M3 22.5h2.5M10.5 22.5H25" /></>),
  rect: icon(<>{ring(6, 7)}{ring(22, 7)}{ring(6, 21)}{ring(22, 21)}<path d="M8.5 7h11M8.5 21h11M6 9.5v9M22 9.5v9" /></>),
  long: icon(<><path d="M4 5h20v18H4zM4 18h20" /><path d="M14 15V8.5M10.8 11.5L14 8.3l3.2 3.2" /></>),
  short: icon(<><path d="M4 5h20v18H4zM4 10h20" /><path d="M14 13v6.5M10.8 16.5l3.2 3.2 3.2-3.2" /></>),
  measure: icon(<path d="M3.5 18.5l15-15 6 6-15 15zM8 14l2.5 2.5M11.5 10.5l3.8 3.8M15 7l2.5 2.5" />),
  text: icon(<path d="M6.5 9V6h15v3M14 6v16M10.5 22h7" />),
  fibext: icon(<>{ring(5, 20)}{ring(11, 8)}{ring(16, 15)}<path d="M6 18L10 10M12.3 9.9l2.5 3.4M18.5 6H25M18.5 11H25M18.5 15H25M18.5 21H25" /></>),
  fibchannel: icon(<>{ring(6, 19)}{ring(15, 6)}<path d="M7.4 17.2l6.2-9.2M9 23L22 5M14 24.5L25 9M19 25l6-8.5" /></>),
  fibtime: icon(<>{ring(5, 22)}{ring(10, 22)}<path d="M5 4v15.5M10 4v15.5M15 4v20M24 4v20M7.2 22h.6" /></>),
  gannfan: icon(<>{ring(5.5, 22.5)}<path d="M7.7 21.8L25 18M7.5 21L24 9M7 20.5L18 4M6 20.2L10 4" /></>),
  xabcd: icon(<>{ring(4, 21)}{ring(9, 7)}{ring(14, 17)}{ring(19, 6)}{ring(24, 20)}<path d="M4.7 19L8.3 9M10 9l3 6M15 15l3-7M19.7 8l3.6 10M6 20.6l6-3M16 17.5l6 2" strokeWidth={1.1} /></>),
  abcd: icon(<>{ring(4.5, 20)}{ring(11, 8)}{ring(17, 17)}{ring(23.5, 5)}<path d="M5.5 18l4.4-8M12.3 9.8l3.4 5.4M18.1 15l4.3-8" /></>),
  headshoulders: icon(<path d="M2.5 23l5-10 3.5 6 3-14 3 14 3.5-6 5 10M2.5 19h23" />),
  elliott: icon(<><path d="M3 24l4-8 3.5 4 5-12 3.5 6L25 4" />{ring(15.5, 8)}</>),
  correction: icon(<><path d="M3 6l7 12 5-7 9 13" />{ring(10, 18)}{ring(15, 11)}</>),
  pricerange: icon(<path d="M4 5h20M4 23h20M14 7v14M10.5 10.5L14 7l3.5 3.5M10.5 17.5L14 21l3.5-3.5" />),
  daterange: icon(<path d="M5 4v20M23 4v20M7 14h14M10.5 10.5L7 14l3.5 3.5M17.5 10.5L21 14l-3.5 3.5" />),
  brush: icon(<path d="M20.5 4.5c1.8-1.2 4 .9 2.8 2.8L15 17l-4-4zM11.5 14.5c-3 0-3.7 2.2-4.1 4.2-.4 2-1.3 3.3-3.4 3.8 3.2 2.1 10.6 1.4 10-5" />),
  highlighter: icon(<path d="M8 17l10.5-12.5 5 4.5L12.5 21zM8 17l-2 5 3 .5 3.5-1.5M14 24h10" />),
  circle: icon(<>{ring(14, 14)}{ring(23.5, 14)}<path d="M23.3 11.8A9.5 9.5 0 1 0 23.3 16.2" /></>),
  ellipse: icon(<><ellipse cx={14} cy={14} rx={11} ry={7.5} />{ring(3, 14)}{ring(25, 14)}</>),
  triangle: icon(<>{ring(14, 6)}{ring(5, 22)}{ring(23, 22)}<path d="M12.9 8L6.1 20M15.1 8l6.8 12M7.3 22h13.4" /></>),
  path: icon(<><path d="M4 22l6-11 6 6 7-12" /><path d="M17.5 5.5L23.2 4.8l.5 5.7" /></>),
  callout: icon(<><rect x={10} y={4} width={15} height={11} rx={2} />{ring(5.5, 22.5)}<path d="M7.1 20.9L12.5 15M13.5 8h8M13.5 11h5" /></>),
  pricelabel: icon(<>{ring(6, 22)}<path d="M8 19.5V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H13zM12.5 11h7" /></>),
  arrowup: icon(<path d="M14 4l8 9h-4.5v11h-7V13H6z" />),
  arrowdown: icon(<path d="M14 24l8-9h-4.5V4h-7v11H6z" />),
  flag: icon(<path d="M7 25V4M7 5h15l-4 5 4 5H7" />),
  sticker: icon(<><circle cx={14} cy={14} r={10.5} /><path d="M9.5 16.5c2.5 3.5 6.5 3.5 9 0M10.5 11v.5M17.5 11v.5" strokeWidth={2} /></>),
};
