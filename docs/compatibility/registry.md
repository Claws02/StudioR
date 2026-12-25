<!-- Written by tests/compatibility/registry.test.ts. Change src/scene/compat.ts, then run: npx vitest run tests/compatibility -u -->
# Compatibility registry

StudioR knows the 983 classes and 14691 saved properties of Roblox 0.751.0.7511587. **All of them are read, shown in Properties and written back**, and classes or properties newer than that are kept word for word. How that is tested: [serialization.md](serialization.md).

This page is about the rest: what you see in the editor and what happens in the play-test. It covers the 340 classes you can insert that Roblox has not deprecated.

| | Classes | Meaning |
|---|---:|---|
| Works | 69 | Shown and behaves as Roblox documents, checked by tests or by eye. Never the same as testing in Roblox |
| Partly | 47 | Shown or simulated with the gaps named below |
| Kept | 224 | Safe in the file and editable, with no effect here |

## Works

- **Actor:** Grouping; its scripts run on the one thread
- **AngularVelocity:** Simulated
- **Attachment:** Positions constraints, lights and effects
- **BillboardGui:** Drawn facing the camera
- **BinaryStringValue:** Changed fires
- **BindableEvent:** Emulated
- **BindableFunction:** Emulated
- **BlockMesh:** Drawn
- **BlurEffect:** Applied to the picture
- **BoolValue:** Changed fires
- **BrickColorValue:** Changed fires
- **CFrameValue:** Changed fires
- **Camera:** Scripted cameras and field of view
- **ClickDetector:** Taps and distance
- **Color3Value:** Changed fires
- **Configuration:** Grouping
- **CornerWedgePart:** Drawn and simulated
- **Folder:** Grouping
- **Frame:** Drawn
- **GeneratedFolder:** Grouping
- **IntValue:** Changed fires
- **Keyframe:** Made and edited
- **KeyframeMarker:** Fires its signal
- **KeyframeSequence:** Made, edited and played
- **LocalScript:** Runs on Roblox’s own open-source Luau VM, in a separate client
- **Model:** Grouping, pivots, PrimaryPart and scale
- **ModuleScript:** require works; asset ids need Roblox
- **Motor6D:** Holds and animates
- **NoCollisionConstraint:** The two parts pass through each other
- **NumberValue:** Changed fires
- **ObjectValue:** Changed fires
- **Part:** Drawn in all five shapes with Roblox’s 40-odd materials redrawn, and simulated
- **PointLight:** Drawn, nearest lights first
- **Pose:** Made and edited, all easing styles
- **ProceduralModel:** Grouping, pivots, PrimaryPart and scale
- **ProximityPrompt:** Shown and held
- **RayValue:** Changed fires
- **RemoteEvent:** Between the server and one client
- **RemoteFunction:** Both directions
- **RigidConstraint:** Holds
- **RodConstraint:** Stiff spring
- **RopeConstraint:** Length limit
- **ScreenGui:** Laid out, drawn and editable by touch
- **Script:** Runs on Roblox’s own open-source Luau VM
- **ScrollingFrame:** Scrolls, automatic canvas size
- **Seat:** Drawn; players sit
- **SpawnLocation:** Drawn; players start here, teams respected
- **SpotLight:** Drawn, nearest lights first
- **SpringConstraint:** Stiffness, damping and free length
- **StringValue:** Changed fires
- **SurfaceGui:** Drawn on its face
- **Team:** Spawning by team
- **Torque:** Simulated
- **UIAspectRatioConstraint:** Applied
- **UICorner:** Applied
- **UIGridLayout:** Applied
- **UIListLayout:** Applied, including wrapping
- **UIPadding:** Applied
- **UIScale:** Applied
- **UISizeConstraint:** Applied
- **UIStroke:** Applied
- **UITextSizeConstraint:** Applied
- **UnreliableRemoteEvent:** Always delivered here; Roblox may drop some
- **Vector3Value:** Changed fires
- **VectorForce:** Simulated
- **ViewportCamera:** Scripted cameras and field of view
- **WedgePart:** Drawn and simulated
- **Weld:** Holds
- **WeldConstraint:** Holds

## Partly

- **Accessory:** Welded and drawn as its parts; avatar fitting needs Roblox
- **AlignOrientation:** One and two attachments
- **AlignPosition:** One and two attachments
- **Animation:** Points at a clip; clips that exist only on Roblox cannot be shown
- **AnimationConstraint:** Animates; physical strength is not simulated
- **Animator:** Plays clips made in StudioR or carrying their uploaded id
- **Atmosphere:** Haze colour and density
- **BallSocketConstraint:** Free joint; limits are not enforced
- **Beam:** Curve, width, colour and transparency; pictures on the beam are not drawn
- **CanvasGroup:** Drawn as a frame
- **ColorCorrectionEffect:** Brightness, contrast and saturation; the tint is not applied
- **CylindricalConstraint:** Slides; turning is simplified
- **Decal:** Pictures from this device are drawn. Pictures on Roblox show a pattern
- **Explosion:** Fires Hit, pushes loose parts, kills characters in reach. The flash is StudioR’s own
- **Fire:** Drawn with StudioR’s own particles
- **ForceField:** Blocks damage; no bubble is drawn
- **HingeConstraint:** Free, motor and servo with limits
- **Humanoid:** Health, walking, jumping, climbing, sitting, MoveTo and death. States are simplified; no swimming
- **ImageButton:** Pictures from this device
- **ImageLabel:** Pictures from this device
- **IntersectOperation:** A box of the right size: Roblox does not document how it stores cut shapes. The original bytes are kept
- **LinearVelocity:** Vector mode
- **MeshPart:** A box of the right size: the mesh itself is on Roblox’s servers. The file keeps the mesh id
- **Motor:** Holds; does not spin by itself
- **NegateOperation:** A box of the right size: Roblox does not document how it stores cut shapes. The original bytes are kept
- **PartOperation:** A box of the right size: Roblox does not document how it stores cut shapes. The original bytes are kept
- **ParticleEmitter:** Rate, speed, size, colour and lifetime. Textures from Roblox show as soft dots
- **PrismaticConstraint:** Slides, motor and servo with limits
- **Sky:** A drawn sky with the right time of day; custom sky pictures are on Roblox
- **Smoke:** Drawn with StudioR’s own particles
- **Sound:** Silent: audio is on Roblox’s servers. Play, Stop and Ended run
- **Sparkles:** Drawn with StudioR’s own particles
- **SpecialMesh:** Head, sphere, cylinder, brick and wedge shapes are drawn. File meshes show as boxes
- **SurfaceLight:** Drawn as a spot light
- **TextBox:** Typing works. Fonts are the closest the device has
- **TextButton:** Drawn and pressable. Fonts are the closest the device has
- **TextLabel:** Drawn with rich text. Fonts are the closest the device has
- **Texture:** Pictures from this device are drawn. Pictures on Roblox show a pattern
- **Tool:** Equips and activates; held in the right hand with Roblox’s default grip
- **Trail:** Follows both attachments and fades; pictures on it are not drawn
- **TrussPart:** Drawn and climbable, with a simpler lattice
- **UIGradient:** Colour; transparency is averaged
- **UnionOperation:** A box of the right size: Roblox does not document how it stores cut shapes. The original bytes are kept
- **UniversalConstraint:** Turns about one axis
- **VehicleSeat:** Drawn; steering and throttle reach scripts. Hinge motors are not driven automatically
- **VideoFrame:** Drawn as an empty frame
- **ViewportFrame:** Drawn as an empty frame

## Kept

- **BloomEffect:** Kept, not drawn
- **Bone:** Kept; skinned meshes are not drawn
- **ChorusSoundEffect:** Kept
- **Clouds:** Kept, not drawn
- **CompressorSoundEffect:** Kept
- **CurveAnimation:** Kept, not played
- **DepthOfFieldEffect:** Kept, not drawn
- **DistortionSoundEffect:** Kept
- **DragDetector:** Kept, does not drag
- **EchoSoundEffect:** Kept
- **EqualizerSoundEffect:** Kept
- **FlangeSoundEffect:** Kept
- **Highlight:** Kept, not drawn
- **LineForce:** Kept, not simulated
- **MaterialVariant:** Kept; parts show the base material
- **PitchShiftSoundEffect:** Kept
- **ReverbSoundEffect:** Kept
- **SelectionBox:** Kept, not drawn
- **SoundGroup:** Kept
- **SunRaysEffect:** Kept, not drawn
- **SurfaceAppearance:** Kept, not drawn
- **TremoloSoundEffect:** Kept
- **UIFlexItem:** Kept, not applied
- **UIPageLayout:** Kept, not applied
- **UITableLayout:** Kept, not applied
- **WorldModel:** Kept, not simulated separately

Also: AccessoryDescription, Accoutrement, AdGui, AdPlacement, AdPortal, AdvancedDragger, AirController, AnimationBinding, AnimationController, AnimationGraphDefinition, AnimationNodeDefinition, AnimationPlayer, AnimationRigData, AnimationValueNodeDefinition, AnimationValueOutputDefinition, Annotation, ArcHandles, AtmosphereSensor, AudioAnalyzer, AudioChannelMixer, AudioChannelSplitter, AudioChorus, AudioCompressor, AudioDeviceInput, AudioDeviceOutput, AudioDistortion, AudioEcho, AudioEmitter, AudioEqualizer, AudioFader, AudioFilter, AudioFlanger, AudioGate, AudioLimiter, AudioListener, AudioPitchShifter, AudioPlayer, AudioRecorder, AudioReverb, AudioSearchParams, AudioSpeechToText, AudioStreamReader, AudioStreamWriter, AudioTextToSpeech, AudioTremolo, AudioWindSynthesizer, AvatarAbilityRules, AvatarAccessoryRules, AvatarAnimationRules, AvatarBodyRules, AvatarClothingRules, AvatarCollisionRules, AvatarEffectDescription, AvatarRules, Backpack, BodyColors, BodyPartDescription, BoxHandleAdornment, Breakpoint, BubbleChatMessageProperties, BuoyancySensor, CharacterMesh, ClimbController, ColorGradingEffect, CompositeValueCurve, ConeHandleAdornment, ControlState, ControllerManager, ControllerPartSensor, CustomFaceControls, CustomLog, CylinderHandleAdornment, DataStoreGetOptions, DataStoreIncrementOptions, DataStoreOptions, DataStoreSetOptions, DebuggerWatch, Dialog, DialogChoice, DigitsRigDescription, Dragger, EulerRotationCurve, ExperienceInviteOptions, ExplorerFilter, FaceControls, FeatureMatchingTable, FileMesh, FloatCurve, FluidForceSensor, FollowRotationBoneBehavior, FollowTwistBoneBehavior, GetTextBoundsParams, GroundController, Handles, HapticEffect, HiddenSurfaceRemovalAsset, HumanoidController, HumanoidDescription, HumanoidRigDescription, IKControl, ImageHandleAdornment, InputAction, InputActionLabel, InputBinding, InputContext, InternalSyncItem, LineHandleAdornment, LocalizationTable, MakeupDescription, MarkerCurve, NavigationGenerator, NavigationLink, NavigationMeshConfiguration, NavigationModifier, Noise, NumberPose, OperationGraph, Pants, ParabolaAdornment, PartOperationAsset, ParticleEmitter2D, Path2D, Path3D, PathfindingLink, PathfindingModifier, PhysicsActivitySensor, PlaneConstraint, Player, PlayerRole, PluginAction, PluginCapabilities, PyramidHandleAdornment, RTAnimationTracker, RealtimeMedia, ReflectionMetadata, ReflectionMetadataCallbacks, ReflectionMetadataClass, ReflectionMetadataClasses, ReflectionMetadataEnum, ReflectionMetadataEnumItem, ReflectionMetadataEnums, ReflectionMetadataEvents, ReflectionMetadataFunctions, ReflectionMetadataMember, ReflectionMetadataProperties, ReflectionMetadataYieldFunctions, RelativeGui, RenderingTest, RotationCurve, SelectionSphere, Shirt, ShirtGraphic, SkateboardController, SphereHandleAdornment, StandalonePluginScripts, StarterGear, StateMachineDefinition, StateMachineTransitionDefinition, StudioAttachment, StudioCallout, StyleDerive, StyleLink, StyleQuery, StyleRule, StyleSheet, SurfaceSelection, SwimController, TeleportOptions, TerrainDetail, TerrainRegion, TextChannel, TextChannelWindow, TextChatCommand, TextChatMessageProperties, TextDocument, TextGenerator, TorsionSpringConstraint, TrackerStreamAnimation, Tween, UIBlur, UIDragDetector, UIShadow, ValueCurve, Vector3Curve, VehicleController, VelocityMotor, VideoDeviceInput, VideoDisplay, VideoPlayer, VisualizationMode, VisualizationModeCategory, Wire, WireframeHandleAdornment, WorkspaceAnnotation, WrapDeformer, WrapLayer, WrapTarget, WrapTextureTransfer
