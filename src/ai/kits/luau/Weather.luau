--!strict
-- Day turns to night, and storms roll in. Other systems read workspace attributes "Weather" and "Night".
local Lighting = game:GetService("Lighting")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Config = require(ReplicatedStorage:WaitForChild("Config"))
local Remotes = ReplicatedStorage:WaitForChild("Remotes")

local Weather = {}
local LOOKS = {
	Clear = { density = 0.28, haze = 0, brightness = 3 },
	Cloudy = { density = 0.38, haze = 1, brightness = 2 },
	Storm = { density = 0.52, haze = 3, brightness = 1 },
}

function Weather.set(name: string)
	local look = LOOKS[name]
	if not look then
		return
	end
	workspace:SetAttribute("Weather", name)
	local info = TweenInfo.new(6)
	local atmosphere = Lighting:FindFirstChildOfClass("Atmosphere")
	if atmosphere then
		TweenService:Create(atmosphere, info, { Density = look.density, Haze = look.haze }):Play()
	end
	TweenService:Create(Lighting, info, { Brightness = look.brightness }):Play()
	if name == "Storm" then
		Remotes.Notify:FireAllClients("A storm is coming. Hunger drops faster.")
	end
end

function Weather.start()
	Weather.set("Clear")
	task.spawn(function()
		local random = Random.new()
		while true do
			task.wait(random:NextNumber(Config.WeatherSeconds.Min, Config.WeatherSeconds.Max))
			local roll = random:NextNumber()
			Weather.set(if roll < 0.5 then "Clear" elseif roll < 0.8 then "Cloudy" else "Storm")
		end
	end)
	task.spawn(function()
		local step = 24 / (Config.DayMinutes * 60)
		local night = false
		workspace:SetAttribute("Night", false)
		while true do
			local passed = task.wait(0.25)
			Lighting.ClockTime += step * passed
			local now = Lighting.ClockTime < 6 or Lighting.ClockTime >= 18.5
			if now ~= night then
				night = now
				workspace:SetAttribute("Night", night)
				Remotes.Notify:FireAllClients(if night then "Night falls. Stay near a fire." else "The sun is up.")
			end
		end
	end)
end

return Weather
