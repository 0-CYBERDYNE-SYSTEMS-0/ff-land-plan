/**
 * Barrel for FarmFriend's grounded architectural PBR runtime shells.
 * Consumed by `src/three/shell.ts` (World3D); creative voxel showcase shells in
 * `src/creative/environments/shells/*` stay completely untouched for `showcase.html`.
 */
export {
  createShellAssembly,
  resolveShellHeight,
  updateShellCutaway,
  type ShellAssembly,
  type ShellCutaway,
  type ShellSpec,
} from './common';
export { makeArchTentShell } from './tent';
export { makeArchGreenhouseShell } from './greenhouse';
export { makeArchHoophouseShell } from './hoophouse';
export { makeArchIndoorShell } from './indoor';
export { makeArchWarehouseShell } from './warehouse';
export { makeArchContainerShell } from './container';
export { makeArchColdFrameShell } from './coldframe';
export { makeArchShrimpRasShell } from './shrimpRas';
export { makeArchAquaponicsHouseShell } from './aquaponicsHouse';
export { makeArchGarageShell } from './garage';
export { makeArchMushroomHouseShell } from './mushroomHouse';
export { makeArchShadeHouseShell } from './shadeHouse';
export { makeArchPassiveSolarGreenhouseShell } from './passiveSolarGreenhouse';
export { makeArchUrbanTerraceShell } from './urbanTerrace';
export { makeArchHouseplantZoneShell } from './houseplantZone';
