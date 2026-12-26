--!strict
-- Starts every system once, in order. PlayerData goes first because the others use it.
local load = require :: any -- the module is chosen by name, so its type is not known ahead of time
local Services = script.Parent:WaitForChild("Services")

local ORDER = { "PlayerData", "Gathering", "Crafting", "Hunger", "Weather", "Enemies", "Exploration", "Coins", "Checkpoints", "Shop" }
for _, name in ORDER do
	local module = Services:FindFirstChild(name)
	if module then
		local ok, message = pcall(function()
			load(module).start()
		end)
		if not ok then
			warn(`{name} did not start: {message}`)
		end
	end
end
