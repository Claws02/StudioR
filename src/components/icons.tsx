import { Anchor, Box, Boxes, Braces, Camera, Circle, Cloud, Code, Cog, Database, Flame, FileCode, Folder, Globe, Hand, Image, Joystick, Lamp, Layers, Lightbulb, Link, MapPin, MessageSquare, Mountain, MousePointerClick, Palette, Radio, Sparkles, SquareDashed, Sun, Tag, Type, User, Users, Volume2, Wrench, Package, Server, Monitor, Armchair, Triangle, Zap } from 'lucide-react';
import type { ComponentType } from 'react';
import { isA, isService } from '@/scene/reflection';

type I = ComponentType<{ size?: number; className?: string }>;
const EXACT: Record<string, [I, string]> = {
  Workspace: [Globe, 'text-primary'], Players: [Users, 'text-accent'], Lighting: [Sun, 'text-accent'], ReplicatedStorage: [Boxes, 'text-primary'], ReplicatedFirst: [Boxes, 'text-primary'], ServerStorage: [Database, 'text-primary'], ServerScriptService: [Server, 'text-primary'],
  StarterGui: [Monitor, 'text-primary'], StarterPack: [Package, 'text-primary'], StarterPlayer: [User, 'text-accent'], Teams: [Users, 'text-primary'], SoundService: [Volume2, 'text-primary'], TextChatService: [MessageSquare, 'text-primary'],
  Model: [Boxes, 'text-ink'], Folder: [Folder, 'text-accent'], Script: [FileCode, 'text-primary'], LocalScript: [Code, 'text-good'], ModuleScript: [Braces, 'text-accent'], Terrain: [Mountain, 'text-good'], Camera: [Camera, 'text-muted'], SpawnLocation: [MapPin, 'text-good'],
  RemoteEvent: [Radio, 'text-accent'], RemoteFunction: [Radio, 'text-primary'], BindableEvent: [Zap, 'text-accent'], BindableFunction: [Zap, 'text-primary'], Humanoid: [User, 'text-good'], Tool: [Wrench, 'text-accent'], Attachment: [Anchor, 'text-good'],
  PointLight: [Lightbulb, 'text-accent'], SpotLight: [Lamp, 'text-accent'], SurfaceLight: [Lamp, 'text-accent'], Decal: [Image, 'text-primary'], Texture: [Image, 'text-primary'], Sound: [Volume2, 'text-primary'], ParticleEmitter: [Sparkles, 'text-accent'], Fire: [Flame, 'text-accent'], Smoke: [Cloud, 'text-muted'],
  ClickDetector: [MousePointerClick, 'text-primary'], ProximityPrompt: [Hand, 'text-primary'], Atmosphere: [Cloud, 'text-primary'], Sky: [Cloud, 'text-primary'], TextLabel: [Type, 'text-ink'], TextButton: [MousePointerClick, 'text-ink'], ImageLabel: [Image, 'text-ink'], Seat: [Armchair, 'text-ink'], VehicleSeat: [Joystick, 'text-ink'], WedgePart: [Triangle, 'text-ink'],
};
const BASE: [string, I, string][] = [['BasePart', Box, 'text-ink'], ['Light', Lightbulb, 'text-accent'], ['JointInstance', Link, 'text-muted'], ['Constraint', Link, 'text-muted'], ['LayerCollector', Layers, 'text-primary'], ['GuiObject', SquareDashed, 'text-ink'], ['UIBase', Palette, 'text-muted'], ['ValueBase', Tag, 'text-accent'], ['PostEffect', Sparkles, 'text-primary']];
export function ClassIcon({ cls, size = 16 }: { cls: string; size?: number }) {
  const [Icon, color] = EXACT[cls] ?? BASE.find(([b]) => isA(cls, b))?.slice(1) as [I, string] | undefined ?? (isService(cls) ? [Cog, 'text-muted'] : [Circle, 'text-muted']) as [I, string];
  return <Icon size={size} className={`shrink-0 ${color}`} />;
}
