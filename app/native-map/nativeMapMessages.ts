export const NATIVE_MAP_CAPABILITIES = [
  'map.mount',
  'map.updateScene',
  'map.motion',
  'map.layout',
  'map.camera',
  'map.location',
  'map.unmount',
] as const;

export const NATIVE_HOME_MAP_CAPABILITIES = ['map.mountHome', 'map.updateHome', 'map.homeCamera'] as const;
