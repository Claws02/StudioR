--!strict
-- Keeps each player's items, level and unlocks. Saves with DataStoreService and never overwrites a save it could not read.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

export type Profile = { items: { [string]: number }, xp: number, level: number, found: { [string]: boolean }, loaded: boolean }

local PlayerData = {}
local profiles: { [Player]: Profile } = {}
local store: DataStore? = nil
local changedCallbacks: { (Player, Profile) -> () } = {}

local function retry(attempts: number, action: () -> any): (boolean, any)
	local ok, result = false, nil
	for i = 1, attempts do
		ok, result = pcall(action)
		if ok then
			return true, result
		end
		task.wait(i)
	end
	return ok, result
end

local function send(player: Player)
	local profile = profiles[player]
	if profile then
		Remotes.StateChanged:FireClient(player, { items = profile.items, xp = profile.xp, level = profile.level, nextLevel = PlayerData.xpForLevel(profile.level + 1) })
	end
end

function PlayerData.xpForLevel(level: number): number
	return Config.XpPerLevel * (level - 1) * level // 2
end

function PlayerData.get(player: Player): Profile?
	return profiles[player]
end

function PlayerData.onChanged(callback: (Player, Profile) -> ())
	table.insert(changedCallbacks, callback)
end

local function changed(player: Player)
	local profile = profiles[player]
	if not profile then
		return
	end
	local stats = player:FindFirstChild("leaderstats")
	if stats then
		for _, value in stats:GetChildren() do
			if value:IsA("IntValue") then
				value.Value = if value.Name == "Level" then profile.level else profile.items[value.Name] or 0
			end
		end
	end
	for _, callback in changedCallbacks do
		task.spawn(callback, player, profile)
	end
	send(player)
end

function PlayerData.count(player: Player, item: string): number
	local profile = profiles[player]
	return profile and profile.items[item] or 0
end

function PlayerData.give(player: Player, item: string, amount: number)
	local profile = profiles[player]
	if not profile then
		return
	end
	profile.items[item] = (profile.items[item] or 0) + amount
	changed(player)
end

-- Takes items only if the player has all of them. Returns whether it did.
function PlayerData.take(player: Player, cost: { [string]: number }): boolean
	local profile = profiles[player]
	if not profile then
		return false
	end
	for item, amount in cost do
		if (profile.items[item] or 0) < amount then
			return false
		end
	end
	for item, amount in cost do
		profile.items[item] -= amount
	end
	changed(player)
	return true
end

function PlayerData.addXp(player: Player, amount: number)
	local profile = profiles[player]
	if not profile then
		return
	end
	profile.xp += amount
	while profile.xp >= PlayerData.xpForLevel(profile.level + 1) do
		profile.level += 1
		Remotes.Notify:FireClient(player, `Level {profile.level}!`)
	end
	changed(player)
end

local function save(player: Player)
	local profile, saved = profiles[player], store
	if not profile or not profile.loaded or not saved then
		return
	end
	local ok, message = retry(3, function()
		saved:SetAsync(`player_{player.UserId}`, { items = profile.items, xp = profile.xp, level = profile.level, found = profile.found })
		return true
	end)
	if not ok then
		warn(`Could not save {player.Name}: {message}`)
	end
end

local function add(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	for _, name in Config.Leaderboard do
		local value = Instance.new("IntValue")
		value.Name = name
		value.Parent = stats
	end
	stats.Parent = player

	local profile: Profile = { items = table.clone(Config.StartingItems), xp = 0, level = 1, found = {}, loaded = false }
	profiles[player] = profile
	if store then
		local loadFrom: DataStore = store
		local ok, data = retry(3, function()
			return loadFrom:GetAsync(`player_{player.UserId}`)
		end)
		if ok then
			profile.loaded = true
			if type(data) == "table" then
				profile.items, profile.xp, profile.level, profile.found = data.items or profile.items, data.xp or 0, data.level or 1, data.found or {}
			end
		else
			Remotes.Notify:FireClient(player, "Your saved progress could not be loaded, so this session will not be saved.")
		end
	end
	changed(player)
end

function PlayerData.start()
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore(Config.SaveName)
	end)
	if ok then
		store = result
	else
		warn("Saving is off: " .. tostring(result))
	end
	Players.PlayerAdded:Connect(add)
	for _, player in Players:GetPlayers() do
		task.spawn(add, player)
	end
	Players.PlayerRemoving:Connect(function(player)
		save(player)
		profiles[player] = nil
	end)
	game:BindToClose(function()
		for _, player in Players:GetPlayers() do
			save(player)
		end
	end)
	task.spawn(function()
		while true do
			task.wait(Config.AutosaveSeconds)
			for _, player in Players:GetPlayers() do
				save(player)
			end
		end
	end)
end

return PlayerData
