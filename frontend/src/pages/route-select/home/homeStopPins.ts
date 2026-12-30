import { MIN_STATION_ZOOM } from "./homeStationTiles";

const MARKER_MARGIN = 16;
const PIN_SPACING_ZOOM = 15;
const THINNED_PIN_SPACING = 36;

interface ScreenPoint {
  x: number;
  y: number;
}

export interface HomeStopScreen {
  zoom: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 지도를 축소하면 기존 핀과 가까운 정류장은 표시하지 않는다.
 * 확대하면 핀이 겹칠 때 좌우로 pinClearance만큼 옮길 공간이 있는지 확인한다.
 */
export function homeStopPinsFor<Stop>(
  stops: readonly Stop[],
  screenPointOf: (stop: Stop) => ScreenPoint,
  screen: HomeStopScreen,
  pinClearance: number,
): { stop: Stop; shift: number }[] {
  const { zoom, left, top, width, height } = screen;
  if (zoom < MIN_STATION_ZOOM) return [];

  const spacing = zoom < PIN_SPACING_ZOOM ? THINNED_PIN_SPACING : 0;
  const kept: ScreenPoint[] = [];
  const pins: { stop: Stop; shift: number }[] = [];
  for (const stop of stops) {
    const { x, y } = screenPointOf(stop);
    if (
      x < left - MARKER_MARGIN ||
      y < top - MARKER_MARGIN ||
      x > left + width + MARKER_MARGIN ||
      y > top + height + MARKER_MARGIN
    )
      continue;
    if (spacing > 0 && kept.some((point) => Math.hypot(point.x - x, point.y - y) < spacing)) continue;

    const pinX =
      spacing > 0
        ? x
        : ([x, x + pinClearance, x - pinClearance].find(
            (candidate) =>
              !kept.some(
                (point) => Math.abs(point.x - candidate) < pinClearance && Math.abs(point.y - y) < pinClearance,
              ),
          ) ?? x);
    kept.push({ x: pinX, y });
    pins.push({ stop, shift: pinX - x });
  }
  return pins;
}
