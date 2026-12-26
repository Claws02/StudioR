<!-- Written by tests/compatibility/registry.test.ts. Refresh with: npx vitest run tests/compatibility -u -->
# What the play-test emulates

Play runs your scripts on Roblox's own open-source Luau VM, twice: once as the server and once as one player's device, with separate copies of the game and RemoteEvents between them. Everything around the VM is StudioR's work: instances, services, physics (Rapier), characters, interface and terrain. **It is an approximation, not the Roblox engine.**

- A method with no code behind it stops with "needs the Roblox engine and is not emulated in StudioR's preview", so a script never passes here by accident.
- An event that never fires says so once in Output. 150 of 371 documented events can fire.
- One player, no network delay beyond one frame, no lag compensation, no streaming.
- Data stores are real within a project on this device, and separate from the ones on Roblox.
- Purchases, badges, teleports, text filtering and web requests answer without contacting anyone, or explain that they need Roblox.
- Physics uses the same gravity, density, friction and bounce numbers, but a different solver: stacks, vehicles and fast parts will behave differently.
- The player is the plain R15 body joined with Motor6Ds. New places on Roblox use AnimationConstraints for player characters (StarterPlayer.AvatarJointUpgrade), so find joints by both classes, as the bundled Clips module does.

For the real engine without Studio, use **Publish > Check it in the real engine**, or publish the place privately and open it in the Roblox app. See [limits](../limits/README.md#5-testing-in-the-real-engine).

| Class | Methods emulated | Not emulated |
|---|---:|---|
| Instance | 33 of 38 | GetStyled, GetStyledPropertyChangedSignal, isDescendantOf, IsPropertyModified, ResetPropertyToDefault |
| Players | 6 of 24 | BanAsync, CreateHumanoidModelFromDescription, CreateHumanoidModelFromDescriptionAsync, CreateHumanoidModelFromUserId, CreateHumanoidModelFromUserIdAsync, GetBanHistoryAsync, GetCharacterAppearanceAsync, GetCharacterAppearanceInfoAsync, GetFriendsAsync, GetHumanoidDescriptionFromOutfitId, GetHumanoidDescriptionFromOutfitIdAsync, GetHumanoidDescriptionFromUserId, GetHumanoidDescriptionFromUserIdAsync, GetNameFromUserIdAsync, GetProfileConfigurationFromUserIdAsync, GetUserIdFromNameAsync, players, UnbanAsync |
| Player | 16 of 54 | AddReplicationFocus, ClearCachedAvatarAppearance, GetCameraState, GetFriendsInServerAsync, GetFriendsInUniverseAsync, GetFriendsOnline, GetFriendsOnlineAsync, GetFriendsWhoPlayedAsync, GetRoleInGroupAsync, IsBestFriendsWith, isFriendsWith, IsFriendsWithAsync, IsVerified, LoadBoolean, loadBoolean, LoadCharacterAppearance, LoadCharacterWithAvatarRulesAsync, LoadCharacterWithHumanoidDescriptionAsync, LoadInstance, loadInstance, LoadNumber, loadNumber, LoadString, loadString and 14 more |
| Humanoid | 14 of 38 | AddCustomStatus, AddStatus, ApplyAvatarRulesAsync, ApplyDescriptionAsync, ApplyDescriptionReset, ApplyDescriptionResetAsync, BuildRigFromAttachments, GetAppliedDescription, GetBodyPartR15, GetCanCollideOnDeath, GetLimb, GetMoveVelocity, GetRelativeVelocityAtFloor, GetStatuses, HasCustomStatus, HasStatus, loadAnimation, PlayEmote, PlayEmoteAsync, RemoveAccessories, RemoveCustomStatus, RemoveStatus, ReplaceBodyPartR15, takeDamage |
| Animator | 2 of 5 | ApplyJointVelocities, GetTrackByAnimationId, StepAnimations |
| AnimationTrack | 6 of 9 | GetParameter, GetParameterDefaults, SetParameter |
| BasePart | 11 of 32 | AngularAccelerationToTorque, ApplyImpulseAtPosition, BindToCollisionSummaries, BreakJoints, breakJoints, GetClosestPointOnSurface, GetJoints, getMass, GetNetworkOwnershipAuto, GetNoCollisionConstraints, GetRenderCFrame, GetRootPart, IntersectAsync, IsGrounded, MakeJoints, makeJoints, Resize, resize, SubtractAsync, TorqueToAngularAcceleration, UnionAsync |
| Model | 9 of 21 | AddPersistentPlayer, breakJoints, GetModelCFrame, GetModelSize, GetPersistentPlayers, MakeJoints, makeJoints, move, moveTo, RemovePersistentPlayer, ResetOrientationToIdentity, SetIdentityOrientation |
| Tool | 2 of 2 | None missing |
| Workspace | 2 of 7 | GetNumAwakeParts, GetPhysicsThrottling, JoinToOutsiders, PGSIsEnabled, UnjoinFromOutsiders |
| WorldRoot | 6 of 27 | ArePartsTouchingOthers, Blockcast, BulkMoveTo, CollisionGroupsAreCollidable, CollisionGroupSetCollidable, findPartOnRay, FindPartOnRayWithIgnoreList, FindPartOnRayWithWhitelist, FindPartsInRegion3, findPartsInRegion3, FindPartsInRegion3WithIgnoreList, FindPartsInRegion3WithWhiteList, GetMaxCollisionGroups, GetRegisteredCollisionGroups, IsCollisionGroupRegistered, IsRegion3Empty, IsRegion3EmptyWithIgnoreList, RegisterCollisionGroup, RenameCollisionGroup, Shapecast, UnregisterCollisionGroup |
| Terrain | 9 of 31 | AutowedgeCell, AutowedgeCells, CellCornerToWorld, CopyRegion, CountCells, FillRegion, GetCell, GetMaterialColor, GetMaterialSlot, GetWaterCell, PasteRegion, ReadVoxelChannels, ReplaceMaterial, ResetMaterialSlot, SetCell, SetCells, SetMaterialColor, SetMaterialSlot, SetWaterCell, WorldToCellPreferEmpty, WorldToCellPreferSolid, WriteVoxelChannels |
| RunService | 8 of 15 | BindToAnimation, BindToAnimationParallel, BindToSimulation, BindToSimulationParallel, GetPredictionStatus, IsResimulating, SetPredictionMode |
| TweenService | 2 of 3 | SmoothDamp |
| UserInputService | 9 of 25 | CreateVirtualInput, GamepadSupports, GetDeviceAcceleration, GetDeviceGravity, GetDeviceRotation, GetGamepadState, GetImageForKeyCode, GetMouseButtonsPressed, GetNavigationGamepads, GetStringForKeyCode, GetSupportedGamepadKeyCodes, GetUserCFrame, IsGamepadButtonDown, IsNavigationGamepad, RecenterUserHeadCFrame, SetNavigationGamepad |
| ContextActionService | 7 of 15 | BindActionToInputTypes, BindActivate, GetAllBoundActionInfo, GetBoundActionInfo, GetCurrentLocalToolIcon, SetDescription, UnbindActivate, UnbindAllActions |
| CollectionService | 8 of 11 | CreateCollection, GetCollection, GetCollections |
| Debris | 1 of 2 | addItem |
| DataStoreService | 4 of 6 | ListDataStoresAsync, SetRateLimitForRequestType |
| GlobalDataStore | 5 of 7 | BatchGetAsync, OnUpdate |
| DataStore | 0 of 5 | GetVersionAsync, GetVersionAtTimeAsync, ListKeysAsync, ListVersionsAsync, RemoveVersionAsync |
| OrderedDataStore | 1 of 1 | None missing |
| MemoryStoreService | 0 of 3 | GetHashMap, GetQueue, GetSortedMap |
| MessagingService | 2 of 2 | None missing |
| HttpService | 7 of 9 | CreateWebStreamClient, GetSecret |
| MarketplaceService | 9 of 30 | BindReceiptHandler, GetDeveloperProductsAsync, GetRobloxSubscriptionDetailsAsync, GetSubscriptionProductInfoAsync, GetUsersPriceLevelsAsync, GetUserSubscriptionDetailsAsync, GetUserSubscriptionPaymentHistoryAsync, GetUserSubscriptionStatusAsync, OpenShop, PlayerOwnsBundle, PlayerOwnsBundleAsync, PromptBulkPurchase, PromptBundlePurchase, PromptCancelSubscription, PromptRobloxSubscriptionPurchase, PromptRobuxTransferAsync, PromptSubscriptionPurchase, PromptVIPServerPurchase, RankProductsAsync, RecommendTopProductsAsync, ProcessReceipt |
| TeleportService | 6 of 15 | GetArrivingTeleportGui, GetLocalPlayerTeleportData, GetPlayerPlaceInstanceAsync, GetTeleportSetting, PromptExperienceDetailsAsync, ReserveServer, ReserveServerAsync, SetTeleportGui, SetTeleportSetting |
| PathfindingService | 1 of 4 | ComputeRawPathAsync, ComputeSmoothPathAsync, FindPathAsync |
| Path | 2 of 4 | CheckOcclusionAsync, GetPointCoordinates |
| PhysicsService | 6 of 15 | CollisionGroupContainsPart, GetCollisionGroupId, GetCollisionGroupName, GetCollisionGroups, GetMaxCollisionGroups, GetRegisteredCollisionGroups, RemoveCollisionGroup, RenameCollisionGroup, UnregisterCollisionGroup |
| SoundService | 1 of 4 | GetListener, GetMixerTime, SetListener |
| Sound | 4 of 7 | pause, play, stop |
| TextChatService | 0 of 8 | CanUserChatAsync, CanUsersChatAsync, CanUsersDirectChatAsync, DisplayBubble, GetChatGroupsAsync, OnBubbleAdded, OnChatWindowAdded, OnIncomingMessage |
| BadgeService | 4 of 9 | CheckUserBadgesAsync, GetBadgeInfoAsync, GetUserBadgesAsync, IsDisabled, IsLegal |
| GuiService | 2 of 18 | AddSelectionParent, AddSelectionTuple, CloseInspectMenu, DismissNotification, GetEmotesMenuOpen, GetGameplayPausedNotificationEnabled, GetInsetArea, GetInspectMenuEnabled, InspectPlayerFromHumanoidDescription, InspectPlayerFromUserId, RemoveSelectionGroup, Select, SendNotification, SetEmotesMenuOpen, SetGameplayPausedNotificationEnabled, SetInspectMenuEnabled |
| GuiObject | 3 of 3 | None missing |
| RemoteEvent | 3 of 3 | None missing |
| RemoteFunction | 2 of 4 | OnClientInvoke, OnServerInvoke |
| BindableEvent | 1 of 1 | None missing |
| BindableFunction | 1 of 2 | OnInvoke |
