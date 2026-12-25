import { ancestry, classExists, isCreatable, isDeprecated, isService } from './reflection';

/** What StudioR does with a class beyond storing it. Every class Roblox lists is read, edited and written without loss. */
export type Level = 'works' | 'partly' | 'kept';
export interface Support { level: Level; note: string }
const kept = (note: string): Support => ({ level: 'kept', note });
const works = (note: string): Support => ({ level: 'works', note }), partly = (note: string): Support => ({ level: 'partly', note });
/** Keyed by class; a class without an entry uses its closest ancestor's. tests/compatibility keeps docs/compatibility/registry.md the same as this. */
const TABLE: Record<string, Support> = {
  Part: works('Drawn in all five shapes with Roblox’s 40-odd materials redrawn, and simulated'), WedgePart: works('Drawn and simulated'), CornerWedgePart: works('Drawn and simulated'), TrussPart: partly('Drawn and climbable, with a simpler lattice'),
  SpawnLocation: works('Drawn; players start here, teams respected'), Seat: works('Drawn; players sit'), VehicleSeat: partly('Drawn; steering and throttle reach scripts. Hinge motors are not driven automatically'),
  MeshPart: partly('A box of the right size: the mesh itself is on Roblox’s servers. The file keeps the mesh id'), PartOperation: partly('A box of the right size: Roblox does not document how it stores cut shapes. The original bytes are kept'),
  SpecialMesh: partly('Head, sphere, cylinder, brick and wedge shapes are drawn. File meshes show as boxes'), BlockMesh: works('Drawn'), CylinderMesh: works('Drawn'),
  Model: works('Grouping, pivots, PrimaryPart and scale'), Folder: works('Grouping'), Configuration: works('Grouping'), Tool: partly('Equips and activates; held in the right hand with Roblox’s default grip'), Accessory: partly('Welded and drawn as its parts; avatar fitting needs Roblox'),
  Humanoid: partly('Health, walking, jumping, climbing, sitting, MoveTo and death. States are simplified; no swimming'), Animator: partly('Plays clips made in StudioR or carrying their uploaded id'), Animation: partly('Points at a clip; clips that exist only on Roblox cannot be shown'), KeyframeSequence: works('Made, edited and played'), Keyframe: works('Made and edited'), Pose: works('Made and edited, all easing styles'), KeyframeMarker: works('Fires its signal'), CurveAnimation: kept('Kept, not played'),
  Terrain: partly('Sculpted, drawn and simulated. Terrain saved by Studio is kept byte for byte; terrain made here travels as a script'),
  Script: works('Runs on Roblox’s own open-source Luau VM'), LocalScript: works('Runs on Roblox’s own open-source Luau VM, in a separate client'), ModuleScript: works('require works; asset ids need Roblox'),
  RemoteEvent: works('Between the server and one client'), RemoteFunction: works('Both directions'), UnreliableRemoteEvent: works('Always delivered here; Roblox may drop some'), BindableEvent: works('Emulated'), BindableFunction: works('Emulated'), ValueBase: works('Changed fires'),
  Weld: works('Holds'), WeldConstraint: works('Holds'), Motor6D: works('Holds and animates'), Motor: partly('Holds; does not spin by itself'), Snap: works('Holds'), ManualWeld: works('Holds'), RigidConstraint: works('Holds'), AnimationConstraint: partly('Animates; physical strength is not simulated'),
  HingeConstraint: partly('Free, motor and servo with limits'), BallSocketConstraint: partly('Free joint; limits are not enforced'), RopeConstraint: works('Length limit'), RodConstraint: works('Stiff spring'), SpringConstraint: works('Stiffness, damping and free length'), PrismaticConstraint: partly('Slides, motor and servo with limits'), CylindricalConstraint: partly('Slides; turning is simplified'), UniversalConstraint: partly('Turns about one axis'), NoCollisionConstraint: works('The two parts pass through each other'),
  AlignPosition: partly('One and two attachments'), AlignOrientation: partly('One and two attachments'), LinearVelocity: partly('Vector mode'), AngularVelocity: works('Simulated'), VectorForce: works('Simulated'), Torque: works('Simulated'), LineForce: kept('Kept, not simulated'), BodyMover: partly('Velocity, position, force and gyro kinds are simulated'),
  Actor: works('Grouping; its scripts run on the one thread'), Attachment: works('Positions constraints, lights and effects'), Bone: kept('Kept; skinned meshes are not drawn'),
  PointLight: works('Drawn, nearest lights first'), SpotLight: works('Drawn, nearest lights first'), SurfaceLight: partly('Drawn as a spot light'),
  Fire: partly('Drawn with StudioR’s own particles'), Smoke: partly('Drawn with StudioR’s own particles'), Sparkles: partly('Drawn with StudioR’s own particles'), ParticleEmitter: partly('Rate, speed, size, colour and lifetime. Textures from Roblox show as soft dots'), Beam: partly('Curve, width, colour and transparency; pictures on the beam are not drawn'), Trail: partly('Follows both attachments and fades; pictures on it are not drawn'), Explosion: partly('Fires Hit, pushes loose parts, kills characters in reach. The flash is StudioR’s own'),
  Decal: partly('Pictures from this device are drawn. Pictures on Roblox show a pattern'), Texture: partly('Pictures from this device are drawn. Pictures on Roblox show a pattern'), SurfaceAppearance: kept('Kept, not drawn'), MaterialVariant: kept('Kept; parts show the base material'),
  Highlight: kept('Kept, not drawn'), SelectionBox: kept('Kept, not drawn'), ForceField: partly('Blocks damage; no bubble is drawn'),
  Sound: partly('Silent: audio is on Roblox’s servers. Play, Stop and Ended run'), SoundGroup: kept('Kept'), SoundEffect: kept('Kept'),
  ScreenGui: works('Laid out, drawn and editable by touch'), SurfaceGui: works('Drawn on its face'), BillboardGui: works('Drawn facing the camera'),
  Frame: works('Drawn'), TextLabel: partly('Drawn with rich text. Fonts are the closest the device has'), TextButton: partly('Drawn and pressable. Fonts are the closest the device has'), TextBox: partly('Typing works. Fonts are the closest the device has'), ImageLabel: partly('Pictures from this device'), ImageButton: partly('Pictures from this device'), ScrollingFrame: works('Scrolls, automatic canvas size'), ViewportFrame: partly('Drawn as an empty frame'), VideoFrame: partly('Drawn as an empty frame'), CanvasGroup: partly('Drawn as a frame'),
  UIListLayout: works('Applied, including wrapping'), UIGridLayout: works('Applied'), UITableLayout: kept('Kept, not applied'), UIPageLayout: kept('Kept, not applied'), UIPadding: works('Applied'), UICorner: works('Applied'), UIStroke: works('Applied'), UIGradient: partly('Colour; transparency is averaged'), UIScale: works('Applied'), UIAspectRatioConstraint: works('Applied'), UISizeConstraint: works('Applied'), UITextSizeConstraint: works('Applied'), UIFlexItem: kept('Kept, not applied'),
  ClickDetector: works('Taps and distance'), ProximityPrompt: works('Shown and held'), DragDetector: kept('Kept, does not drag'), Team: works('Spawning by team'), Camera: works('Scripted cameras and field of view'),
  Sky: partly('A drawn sky with the right time of day; custom sky pictures are on Roblox'), Atmosphere: partly('Haze colour and density'), Clouds: kept('Kept, not drawn'), BloomEffect: kept('Kept, not drawn'), BlurEffect: works('Applied to the picture'), ColorCorrectionEffect: partly('Brightness, contrast and saturation; the tint is not applied'), DepthOfFieldEffect: kept('Kept, not drawn'), SunRaysEffect: kept('Kept, not drawn'),
  WorldModel: kept('Kept, not simulated separately'),
};
export function supportOf(cls: string): Support {
  if (!classExists(cls)) return { level: 'kept', note: 'Newer than StudioR’s class list. Kept and written back unchanged' };
  for (const c of ancestry(cls)) if (TABLE[c]) return TABLE[c];
  return { level: 'kept', note: 'Kept, editable in Properties and written back unchanged. Nothing shows or runs here' };
}
export const covered = () => Object.keys(TABLE);
export const insertable = (names: string[]) => names.filter((c) => isCreatable(c) && !isService(c) && !isDeprecated(c));
