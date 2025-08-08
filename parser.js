// parser.js
// Parse the monthly dump, then add "total" and "before" fields using the real totals list.
// Skips stray CSV-like lines (e.g., "Case,Total Unboxings" or "Some Case,12345").
//
// Usage: node parser.js monthly.txt output.json

const fs = require("fs");

if (process.argv.length < 4) {
	console.error("Usage: node parser.js <monthly.txt> <output.json>");
	process.exit(1);
}

const monthlyPath = process.argv[2];
const outPath = process.argv[3];

// ---- real totals ----
var totalsPairs = [
	["Clutch Case", 156580769],
	["Fracture Case", 156497757],
	["Dreams & Nightmares Case", 151315743],
	["Revolution Case", 110132953],
	["Recoil Case", 101558100],
	["Danger Zone Case", 95301455],
	["Snakebite Case", 91604143],
	["Spectrum 2 Case", 83466286],
	["Prisma 2 Case", 77979107],
	["Gamma 2 Case", 73394947],
	["Chroma 2 Case", 69823361],
	["Prisma Case", 68563831],
	["Anubis Collection Package", 66549832],
	["Operation Breakout Weapon Case", 65991305],
	["Operation Phoenix Weapon Case", 60124740],
	["Glove Case", 59882819],
	["Spectrum Case", 57098461],
	["Kilowatt Case", 54422492],
	["Falchion Case", 54132953],
	["Chroma 3 Case", 51675213],
	["Gamma Case", 49734147],
	["Horizon Case", 43713200],
	["Fever Case", 42343779],
	["Operation Broken Fang Case", 41082621],
	["Shadow Case", 38919278],
	["CS20 Case", 32772632],
	["Chroma Case", 32768091],
	["Revolver Case", 28562094],
	["Operation Riptide Case", 27580246],
	["Operation Wildfire Case", 25589743],
	["Huntsman Weapon Case", 24751149],
	["Operation Vanguard Weapon Case", 20769230],
	["Gallery Case", 20161156],
	["Shattered Web Case", 17196581],
	["Winter Offensive Weapon Case", 14678182],
	["eSports 2014 Summer Case", 12943969],
	["eSports 2013 Winter Case", 7959069],
	["Operation Hydra Case", 5891737],
	["CS:GO Weapon Case", 4992769],
	["CS:GO Weapon Case 2", 4509686],
	["CS:GO Weapon Case 3", 4363960],
	["Operation Bravo Case", 3957411],
	["eSports 2013 Case", 3170769],
];

// ---- helpers ----
function lineIsBlank(s) {
	return !s || !s.trim();
}
var dataRe = /^VM\d+:\d+\s+(\d{4}-\d{2})\s*:\s*(-?\d+)\s*$/;
function norm(s) {
	return String(s).toLowerCase().replace(/\s+/g, " ").trim();
}
// looks like a CSV header or "CaseName,12345"
var csvHeaderRe = /^case\s*,\s*total\s*unboxings\s*$/i;
var csvRowRe = /^.+,\s*-?\d+\s*$/;

function sortPeriods(obj) {
	var keys = Object.keys(obj).sort(function (a, b) {
		var aSplit = a.split("-");
		var bSplit = b.split("-");
		var ay = parseInt(aSplit[0], 10);
		var by = parseInt(bSplit[0], 10);
		var ap = parseInt(aSplit[1], 10);
		var bp = parseInt(bSplit[1], 10);
		if (ay !== by) return ay - by;
		return ap - bp;
	});
	var sorted = {};
	for (var i = 0; i < keys.length; i++) sorted[keys[i]] = obj[keys[i]];
	return sorted;
}

// Build normalized totals index
var totalsIndex = {};
for (var i = 0; i < totalsPairs.length; i++) {
	var name = totalsPairs[i][0];
	var total = totalsPairs[i][1];
	totalsIndex[norm(name)] = { name: name, total: total };
}

// ---- parse monthly dump ----
var monthlyRaw = fs.readFileSync(monthlyPath, "utf8").replace(/^\uFEFF/, ""); // strip BOM
var lines = monthlyRaw.split(/\r?\n/);

var monthlyByCase = {};
var caseNameToNorm = {};
var currentCase = null;
var skippedCsv = 0;

for (var li = 0; li < lines.length; li++) {
	var rawLine = lines[li];
	var line = rawLine.trim();
	if (lineIsBlank(line)) continue;

	// Skip stray CSV header/rows that were pasted into the monthly file
	if (csvHeaderRe.test(line) || csvRowRe.test(line)) {
		skippedCsv++;
		continue;
	}

	var m = line.match(dataRe);
	if (m) {
		if (!currentCase) currentCase = "Unknown Case";
		if (!monthlyByCase[currentCase]) monthlyByCase[currentCase] = {};
		var period = m[1];
		var value = Number(m[2]);
		monthlyByCase[currentCase][period] = value;
	} else {
		// treat as case title
		currentCase = line;
		caseNameToNorm[currentCase] = norm(currentCase);
		if (!monthlyByCase[currentCase]) monthlyByCase[currentCase] = {};
	}
}

// Sort months inside each case
var caseNames = Object.keys(monthlyByCase);
for (i = 0; i < caseNames.length; i++) {
	var cn = caseNames[i];
	monthlyByCase[cn] = sortPeriods(monthlyByCase[cn]);
}

// ---- merge totals & compute before ----
var out = {};
var matched = 0;
var missingTotals = [];
var totalsOnly = [];

// Add cases from monthly dump + totals
for (i = 0; i < caseNames.length; i++) {
	cn = caseNames[i];
	var months = monthlyByCase[cn];
	var key = caseNameToNorm[cn] || norm(cn);
	var totalRec = totalsIndex[key] || null;

	var monthlySum = 0;
	var monthVals = Object.values(months);
	for (var j = 0; j < monthVals.length; j++) monthlySum += monthVals[j];

	var totalVal = totalRec ? totalRec.total : null;
	var beforeVal = totalVal != null ? totalVal - monthlySum : null;

	if (totalRec) matched++;
	else missingTotals.push(cn);

	out[cn] = {
		monthly: months,
		total: totalVal,
		before: beforeVal,
	};
}

// Add cases only in totals (not present in monthly)
var allTotals = Object.keys(totalsIndex);
for (i = 0; i < allTotals.length; i++) {
	var normName = allTotals[i];
	var rec = totalsIndex[normName];
	var already = false;

	if (out.hasOwnProperty(rec.name)) already = true;
	if (!already) {
		var outKeys = Object.keys(out);
		for (j = 0; j < outKeys.length; j++) {
			if (norm(outKeys[j]) === norm(rec.name)) {
				already = true;
				break;
			}
		}
	}

	if (!already) {
		totalsOnly.push(rec.name);
		out[rec.name] = {
			monthly: {},
			total: rec.total,
			before: rec.total,
		};
	}
}

// ---- write output ----
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");

console.log("Wrote " + outPath);
console.log("Matched cases with totals: " + matched);
if (skippedCsv) console.log("Skipped CSV-like lines: " + skippedCsv);
if (missingTotals.length)
	console.warn("No total found for: " + missingTotals.join("; "));
if (totalsOnly.length)
	console.warn(
		"Cases only in totals (added with empty monthly): " + totalsOnly.join("; ")
	);
