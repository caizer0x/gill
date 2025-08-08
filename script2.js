// drops_and_estimates.js
// Build drop pools from events, compute per-case probabilities for any date,
// and estimate total drops of each case using monthly MAU and a cases/account schedule.
// All case names are full (no abbreviations).

// ===================== Defaults (edit here) =====================
// Dates that affect drop mechanics
let DATE_CACHE_RELEASE = parseDate("2019-10-18");
let DATE_NONPRIME_START = parseDate("2019-10-26");
let DATE_NONPRIME_END = parseDate("2021-06-03");

// Drop split assumptions
let PRE_CACHE_COMMON_SHARE = 0.99; // ~90% to "common" before 2019-10-18
let PRE_CACHE_RARE_SHARE = 0.01; // ~10% to "rare"   before 2019-10-18
let PRIME_COMMON_SHARE = 0.99; // ~99% to prime/common after 2019-10-18
let PRIME_RARE_SHARE = 0.01; // ~1%  to rare         after 2019-10-18

// Cases-per-account (CPAM) schedule (both 2.0 by default, per your request)
let CASES_PER_ACCOUNT_BEFORE = 2.6; // before change date (1-3 hrs to get first so most players should have gotten it, and bots and more dedicated players could get 2+ (low odds), lets assume about .6 a week)
let CASES_PER_ACCOUNT_AFTER = 1.8; // (can only get 1 case from level up per week now, assume .45 cases per week)
let CASES_PER_ACCOUNT_CHANGE_DATE = parseDate("2023-06-01");

// Non-Prime share during the NP window (2019-10-26 → 2021-06-03).
// Meaning: this fraction of MAU *only* sees Non-Prime drops,
// while Prime+Rare are computed from the remaining share.
let NON_PRIME_SHARE = 0.125; // 12.5%

// ===================== Date helpers =====================
function toISODate(d) {
	return d.toISOString().slice(0, 10);
}
function parseDate(yyyy_mm_dd) {
	const [y, m, d] = yyyy_mm_dd.split("-").map(Number);
	return new Date(Date.UTC(y, m - 1, d));
}
function addDays(d, n) {
	const x = new Date(d.getTime());
	x.setUTCDate(x.getUTCDate() + n);
	return x;
}
function daysInMonthUTC(year, month1to12) {
	return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}
function monthStartUTC(year, month1to12) {
	return new Date(Date.UTC(year, month1to12 - 1, 1));
}
function monthEndUTC(year, month1to12) {
	return new Date(
		Date.UTC(year, month1to12 - 1, daysInMonthUTC(year, month1to12))
	);
}
function cmpDate(a, b) {
	return a.getTime() - b.getTime();
}

// ===================== Case names (full) =====================
const CASES = {
	WC1: "CS:GO Weapon Case",
	WC2: "CS:GO Weapon Case 2",
	WC3: "CS:GO Weapon Case 3",
	WINO: "Winter Offensive Case",
	ESP13: "eSports 2013 Case",
	ESP13W: "eSports 2013 Winter Case",
	ESP14: "eSports 2014 Summer Case",
	BRAVO: "Operation Bravo Case",
	PHOEN: "Operation Phoenix Case",
	HUNT: "Huntsman Case",
	BRK: "Operation Breakout Case",
	CHR1: "Chroma Case",
	CHR2: "Chroma 2 Case",
	CHR3: "Chroma 3 Case",
	FAL: "Falchion Case",
	SHDW: "Shadow Case",
	REV: "Revolver Case",
	WILD: "Operation Wildfire Case",
	GAM1: "Gamma Case",
	GAM2: "Gamma 2 Case",
	GLOV: "Glove Case",
	SPEC1: "Spectrum Case",
	HYDRA: "Operation Hydra Case",
	SPEC2: "Spectrum 2 Case",
	CLUT: "Clutch Case",
	HZON: "Horizon Case",
	DZ: "Danger Zone Case",
	PRIS1: "Prisma Case",
	CS20: "CS20 Case",
	PRIS2: "Prisma 2 Case",
	FRAC: "Fracture Case",
	SNAK: "Snakebite Case",
	DN: "Dreams & Nightmares Case",
	RECO: "Recoil Case",
	REVO: "Revolution Case",
	KILO: "Kilowatt Case",
	VANG: "Operation Vanguard Case",
};

// ===================== Event list (chronological) =====================
// Types:
//  'add_common'     -> add to the common/prime list
//  'prime_reset'    -> clear the prime/common list (2019-10-18 CS20-only week)
//  'move_to_rare'   -> remove from common (if present), add to Rare
//  'add_to_rare'    -> add to Rare without removing from other lists (used for op cases when op ends)
//  'discontinue'    -> remove from all pools (no drops)
//  'np_add'         -> add to Non-Prime pool (2019-10-26 -> 2021-06-03 window)
//  'np_remove'      -> remove from Non-Prime pool
//  'prime_to_np'    -> move from Prime/Common to Non-Prime
//  'np_all_to_rare' -> on 2021-06-03 move everything in NP to Rare and clear NP
const EVENTS = [
	// 2013
	{ date: "2013-08-14", type: "add_common", case: CASES.WC1 },
	{ date: "2013-08-14", type: "add_common", case: CASES.ESP13 },
	{ date: "2013-11-08", type: "add_common", case: CASES.WC2 },
	{ date: "2013-11-28", type: "move_to_rare", case: CASES.WC1 },

	{ date: "2013-12-18", type: "add_common", case: CASES.WINO },
	{ date: "2013-12-18", type: "add_common", case: CASES.ESP13W },
	{ date: "2013-12-18", type: "discontinue", case: CASES.ESP13 },
	{ date: "2014-02-12", type: "move_to_rare", case: CASES.WC2 },

	// 2014
	{ date: "2014-02-05", type: "add_to_rare", case: CASES.BRAVO },
	{ date: "2014-02-12", type: "add_common", case: CASES.WC3 },
	{ date: "2014-02-20", type: "add_common", case: CASES.PHOEN },
	{ date: "2014-05-01", type: "add_common", case: CASES.HUNT },
	{ date: "2014-07-01", type: "add_common", case: CASES.BRK },
	{ date: "2014-07-10", type: "add_common", case: CASES.ESP14 },
	{ date: "2014-07-10", type: "discontinue", case: CASES.ESP13W },
	{ date: "2014-10-01", type: "move_to_rare", case: CASES.WINO },

	// 2015
	{ date: "2015-01-08", type: "add_common", case: CASES.CHR1 },
	{ date: "2015-03-31", type: "add_common", case: CASES.VANG },
	{ date: "2015-04-15", type: "move_to_rare", case: CASES.HUNT },
	{ date: "2015-04-15", type: "move_to_rare", case: CASES.WC3 },
	{ date: "2015-04-15", type: "add_common", case: CASES.CHR2 },
	{ date: "2015-05-26", type: "add_common", case: CASES.FAL },
	{ date: "2015-09-17", type: "move_to_rare", case: CASES.CHR1 },
	{ date: "2015-09-17", type: "add_common", case: CASES.SHDW },
	{ date: "2015-09-17", type: "discontinue", case: CASES.ESP14 },
	{ date: "2015-12-08", type: "add_common", case: CASES.REV },
	{ date: "2015-12-08", type: "move_to_rare", case: CASES.PHOEN },
	{ date: "2015-12-08", type: "move_to_rare", case: CASES.VANG },

	// 2016
	{ date: "2016-02-17", type: "add_common", case: CASES.WILD },
	{ date: "2016-04-20", type: "add_common", case: CASES.CHR3 },
	{ date: "2016-04-20", type: "move_to_rare", case: CASES.BRK },
	{ date: "2016-06-15", type: "add_common", case: CASES.GAM1 },
	{ date: "2016-06-15", type: "move_to_rare", case: CASES.FAL },
	{ date: "2016-08-18", type: "add_common", case: CASES.GAM2 },
	{ date: "2016-08-18", type: "move_to_rare", case: CASES.SHDW },
	{ date: "2016-11-28", type: "add_common", case: CASES.GLOV },
	// Revolver left active Prime/common on Glove Case release:
	{ date: "2016-11-28", type: "move_to_rare", case: CASES.REV },

	// 2017
	{ date: "2017-03-15", type: "add_common", case: CASES.SPEC1 },
	{ date: "2017-03-15", type: "move_to_rare", case: CASES.CHR2 },
	{ date: "2017-09-14", type: "add_common", case: CASES.SPEC2 },
	{ date: "2017-09-14", type: "move_to_rare", case: CASES.WILD },
	{ date: "2017-11-13", type: "add_to_rare", case: CASES.HYDRA }, // Op end → rare

	// 2018
	{ date: "2018-02-15", type: "add_common", case: CASES.CLUT },
	{ date: "2018-02-15", type: "move_to_rare", case: CASES.GAM1 },
	{ date: "2018-08-02", type: "add_common", case: CASES.HZON },
	{ date: "2018-12-06", type: "add_common", case: CASES.DZ },
	{ date: "2018-12-06", type: "move_to_rare", case: CASES.GLOV },

	// 2019 (pre-Cache)
	{ date: "2019-03-13", type: "add_common", case: CASES.PRIS1 },
	{ date: "2019-03-13", type: "move_to_rare", case: CASES.SPEC1 },

	// 2019-10-18 Cache & Release
	{ date: "2019-10-18", type: "prime_reset" },
	{ date: "2019-10-18", type: "add_common", case: CASES.CS20 },

	// 2019-10-26 Prime returns to 5; Non-Prime pool appears
	{ date: "2019-10-26", type: "add_common", case: CASES.CLUT },
	{ date: "2019-10-26", type: "add_common", case: CASES.DZ },
	{ date: "2019-10-26", type: "add_common", case: CASES.PRIS1 },
	{ date: "2019-10-26", type: "add_common", case: CASES.SPEC2 },
	// Initial Non-Prime pool (community-reconstructed):
	{ date: "2019-10-26", type: "np_add", case: CASES.GAM1 },
	{ date: "2019-10-26", type: "np_add", case: CASES.GAM2 },
	{ date: "2019-10-26", type: "np_add", case: CASES.SHDW },
	{ date: "2019-10-26", type: "np_add", case: CASES.CHR2 },
	{ date: "2019-10-26", type: "np_add", case: CASES.SPEC1 },
	{ date: "2019-10-26", type: "np_add", case: CASES.REV },
	// Spectrum (1) leaves NP around Shattered Web start
	{ date: "2019-11-19", type: "np_remove", case: CASES.SPEC1 },

	// 2020-03-31 Prisma 2; Spectrum 2 -> NP
	{ date: "2020-03-31", type: "add_common", case: CASES.PRIS2 },
	{ date: "2020-03-31", type: "prime_to_np", case: CASES.SPEC2 },
	// NP rotation consensus: Shadow, Chroma 2 leave NP this day:
	{ date: "2020-03-31", type: "np_remove", case: CASES.SHDW },
	{ date: "2020-03-31", type: "np_remove", case: CASES.CHR2 },
	// Completeness: by 2020, Horizon & Chroma 3 are observed in NP (carry them to 2021-06-03):
	{ date: "2020-03-31", type: "np_add", case: CASES.HZON },
	{ date: "2020-03-31", type: "np_add", case: CASES.CHR3 },

	// 2020-08-06 Fracture; CS20 -> NP; Gamma 1 leaves NP
	{ date: "2020-08-06", type: "add_common", case: CASES.FRAC },
	{ date: "2020-08-06", type: "prime_to_np", case: CASES.CS20 },
	{ date: "2020-08-06", type: "np_remove", case: CASES.GAM1 },

	// 2021-05-03 Snakebite enters; Prisma -> Rare
	{ date: "2021-05-03", type: "add_common", case: CASES.SNAK },
	{ date: "2021-05-03", type: "move_to_rare", case: CASES.PRIS1 },

	// 2021-06-03 Non-Prime drops removed; all NP -> Rare
	{ date: "2021-06-03", type: "np_all_to_rare" },
	// Explicit marks on that date (harmless if already Rare via NP):
	{ date: "2021-06-03", type: "move_to_rare", case: CASES.HZON },
	{ date: "2021-06-03", type: "move_to_rare", case: CASES.CHR3 },

	// 2022-01-20 Dreams & Nightmares; Danger Zone -> Rare
	{ date: "2022-01-20", type: "add_common", case: CASES.DN },
	{ date: "2022-01-20", type: "move_to_rare", case: CASES.DZ },

	// 2022-07-01 Recoil; Prisma 2 -> Rare
	{ date: "2022-07-01", type: "add_common", case: CASES.RECO },
	{ date: "2022-07-01", type: "move_to_rare", case: CASES.PRIS2 },

	// 2023-02-10 Revolution; Clutch -> Rare
	{ date: "2023-02-10", type: "add_common", case: CASES.REVO },
	{ date: "2023-02-10", type: "move_to_rare", case: CASES.CLUT },

	// 2024-02-06 Kilowatt; Snakebite -> Rare
	{ date: "2024-02-06", type: "add_common", case: CASES.KILO },
	{ date: "2024-02-06", type: "move_to_rare", case: CASES.SNAK },
]
	.map((e) => ({ ...e, dateObj: parseDate(e.date) }))
	.sort((a, b) => cmpDate(a.dateObj, b.dateObj));

// ===================== Engine to apply events =====================
function applyEventsUpTo(targetDate) {
	const state = {
		common: new Set(), // "common" pre-2019; "prime/common" post-2019
		rare: new Set(),
		np: new Set(),
		discontinued: new Set(),
	};

	for (const ev of EVENTS) {
		if (cmpDate(ev.dateObj, targetDate) > 0) break;

		const c = ev.case;
		switch (ev.type) {
			case "add_common":
				state.common.add(c);
				state.discontinued.delete(c);
				break;
			case "prime_reset":
				state.common.clear();
				break;
			case "move_to_rare":
				state.common.delete(c);
				state.rare.add(c);
				state.discontinued.delete(c);
				break;
			case "add_to_rare":
				state.rare.add(c);
				state.discontinued.delete(c);
				break;
			case "discontinue":
				state.common.delete(c);
				state.rare.delete(c);
				state.np.delete(c);
				state.discontinued.add(c);
				break;
			case "np_add":
				state.np.add(c);
				break;
			case "np_remove":
				state.np.delete(c);
				state.rare.add(c);
				break;
			case "prime_to_np":
				state.common.delete(c);
				state.rare.delete(c);
				state.np.add(c);
				break;
			case "np_all_to_rare":
				for (const x of state.np) state.rare.add(x);
				state.np.clear();
				break;
			default:
				break;
		}
	}

	// Clean out anything discontinued
	for (const c of state.discontinued) {
		state.common.delete(c);
		state.rare.delete(c);
		state.np.delete(c);
	}
	return state;
}

function getSplits(targetDate) {
	if (cmpDate(targetDate, DATE_CACHE_RELEASE) < 0) {
		return {
			commonShare: PRE_CACHE_COMMON_SHARE,
			rareShare: PRE_CACHE_RARE_SHARE,
			npMode: "mirror",
		};
	}
	if (cmpDate(targetDate, DATE_NONPRIME_START) < 0) {
		return {
			commonShare: PRIME_COMMON_SHARE,
			rareShare: PRIME_RARE_SHARE,
			npMode: "mirror",
		};
	}
	if (cmpDate(targetDate, DATE_NONPRIME_END) < 0) {
		return {
			commonShare: PRIME_COMMON_SHARE,
			rareShare: PRIME_RARE_SHARE,
			npMode: "np-only",
		};
	}
	return {
		commonShare: PRIME_COMMON_SHARE,
		rareShare: PRIME_RARE_SHARE,
		npMode: "none",
	};
}

function getDropsOn(yyyy_mm_dd) {
	const target = parseDate(yyyy_mm_dd);
	const state = applyEventsUpTo(target);
	const splits = getSplits(target);

	const prime = new Map();
	const primeCommon = Array.from(state.common);
	const rareList = Array.from(state.rare);

	if (primeCommon.length > 0) {
		const p = splits.commonShare / primeCommon.length;
		for (const c of primeCommon) prime.set(c, (prime.get(c) || 0) + p);
	}
	if (rareList.length > 0) {
		const p = splits.rareShare / rareList.length;
		for (const c of rareList) prime.set(c, (prime.get(c) || 0) + p);
	}

	let np = new Map();
	if (splits.npMode === "np-only") {
		const npList = Array.from(state.np);
		if (npList.length) {
			const p = 1 / npList.length;
			np = new Map(npList.map((c) => [c, p]));
		}
	} else if (splits.npMode === "mirror") {
		np = new Map(prime);
	} // else 'none': no NP drops

	return { primeRates: prime, nonPrimeRates: np, mode: splits.npMode };
}

// ===================== MAU data (millions) =====================
// Only the fields we need: label, year, month, mau
const MAU_MONTHS = [
	{ label: "July 2025", year: 2025, month: 7, mau: 29.44 },
	{ label: "June 2025", year: 2025, month: 6, mau: 32.32 },
	{ label: "May 2025", year: 2025, month: 5, mau: 33.24 },
	{ label: "April 2025", year: 2025, month: 4, mau: 33.46 },
	{ label: "March 2025", year: 2025, month: 3, mau: 33.27 },
	{ label: "February 2025", year: 2025, month: 2, mau: 32.11 },
	{ label: "January 2025", year: 2025, month: 1, mau: 29.25 },
	{ label: "December 2024", year: 2024, month: 12, mau: 29.24 },
	{ label: "November 2024", year: 2024, month: 11, mau: 27.27 },
	{ label: "October 2024", year: 2024, month: 10, mau: 26.54 },
	{ label: "September 2024", year: 2024, month: 9, mau: 26.76 },
	{ label: "August 2024", year: 2024, month: 8, mau: 28.72 },
	{ label: "July 2024", year: 2024, month: 7, mau: 28.01 },
	{ label: "June 2024", year: 2024, month: 6, mau: 30.32 },
	{ label: "May 2024", year: 2024, month: 5, mau: 30.67 },
	{ label: "April 2024", year: 2024, month: 4, mau: 29.78 },
	{ label: "March 2024", year: 2024, month: 3, mau: 28.34 },
	{ label: "February 2024", year: 2024, month: 2, mau: 25.17 },
	{ label: "January 2024", year: 2024, month: 1, mau: 24.35 },
	{ label: "December 2023", year: 2023, month: 12, mau: 24.64 },
	{ label: "November 2023", year: 2023, month: 11, mau: 22.86 },
	{ label: "October 2023", year: 2023, month: 10, mau: 25.42 },
	{ label: "September 2023", year: 2023, month: 9, mau: 31.24 },
	{ label: "August 2023", year: 2023, month: 8, mau: 29.51 },
	{ label: "July 2023", year: 2023, month: 7, mau: 28.21 },
	{ label: "June 2023", year: 2023, month: 6, mau: 34.75 },
	{ label: "May 2023", year: 2023, month: 5, mau: 35.76 },
	{ label: "April 2023", year: 2023, month: 4, mau: 29.38 },
	{ label: "March 2023", year: 2023, month: 3, mau: 27.0 },
	{ label: "February 2023", year: 2023, month: 2, mau: 25.76 },
	{ label: "January 2023", year: 2023, month: 1, mau: 23.24 },
	{ label: "December 2022", year: 2022, month: 12, mau: 20.14 },
	{ label: "November 2022", year: 2022, month: 11, mau: 19.87 },
	{ label: "October 2022", year: 2022, month: 10, mau: 19.47 },
	{ label: "September 2022", year: 2022, month: 9, mau: 19.8 },
	{ label: "August 2022", year: 2022, month: 8, mau: 20.53 },
	{ label: "July 2022", year: 2022, month: 7, mau: 19.02 },
	{ label: "June 2022", year: 2022, month: 6, mau: 18.31 },
	{ label: "May 2022", year: 2022, month: 5, mau: 18.08 },
	{ label: "April 2022", year: 2022, month: 4, mau: 18.21 },
	{ label: "March 2022", year: 2022, month: 3, mau: 18.61 },
	{ label: "February 2022", year: 2022, month: 2, mau: 20.31 },
	{ label: "January 2022", year: 2022, month: 1, mau: 19.28 },
	{ label: "December 2021", year: 2021, month: 12, mau: 17.49 },
	{ label: "November 2021", year: 2021, month: 11, mau: 17.54 },
	{ label: "October 2021", year: 2021, month: 10, mau: 16.4 },
	{ label: "September 2021", year: 2021, month: 9, mau: 16.39 },
	{ label: "August 2021", year: 2021, month: 8, mau: 16.39 },
	{ label: "July 2021", year: 2021, month: 7, mau: 16.19 },
	{ label: "June 2021", year: 2021, month: 6, mau: 17.58 },
	{ label: "May 2021", year: 2021, month: 5, mau: 21.11 },
	{ label: "April 2021", year: 2021, month: 4, mau: 23.15 },
	{ label: "March 2021", year: 2021, month: 3, mau: 23.71 },
	{ label: "February 2021", year: 2021, month: 2, mau: 23.71 },
	{ label: "January 2021", year: 2021, month: 1, mau: 23.83 },
	{ label: "December 2020", year: 2020, month: 12, mau: 22.97 },
	{ label: "November 2020", year: 2020, month: 11, mau: 21.4 },
	{ label: "October 2020", year: 2020, month: 10, mau: 19.64 },
	{ label: "September 2020", year: 2020, month: 9, mau: 19.4 },
	{ label: "August 2020", year: 2020, month: 8, mau: 20.48 },
	{ label: "July 2020", year: 2020, month: 7, mau: 20.03 },
	{ label: "June 2020", year: 2020, month: 6, mau: 21.49 },
	{ label: "May 2020", year: 2020, month: 5, mau: 24.6 },
	{ label: "April 2020", year: 2020, month: 4, mau: 27.44 },
	{ label: "March 2020", year: 2020, month: 3, mau: 21.47 },
	{ label: "February 2020", year: 2020, month: 2, mau: 17.41 },
	{ label: "January 2020", year: 2020, month: 1, mau: 16.04 },
	{ label: "December 2019", year: 2019, month: 12, mau: 14.57 },
	{ label: "November 2019", year: 2019, month: 11, mau: 13.63 },
	{ label: "October 2019", year: 2019, month: 10, mau: 13.09 },
	{ label: "September 2019", year: 2019, month: 9, mau: 13.15 },
	{ label: "August 2019", year: 2019, month: 8, mau: 13.28 },
	{ label: "July 2019", year: 2019, month: 7, mau: 12.6 },
	{ label: "June 2019", year: 2019, month: 6, mau: 12.46 },
	{ label: "May 2019", year: 2019, month: 5, mau: 11.66 },
	{ label: "April 2019", year: 2019, month: 4, mau: 11.26 },
	{ label: "March 2019", year: 2019, month: 3, mau: 12.49 },
	{ label: "February 2019", year: 2019, month: 2, mau: 11.88 },
	{ label: "January 2019", year: 2019, month: 1, mau: 12.84 },
	{ label: "December 2018", year: 2018, month: 12, mau: 12.66 },
	{ label: "November 2018", year: 2018, month: 11, mau: 9.92 },
	{ label: "October 2018", year: 2018, month: 10, mau: 10.43 },
	{ label: "September 2018", year: 2018, month: 9, mau: 10.66 },
	{ label: "August 2018", year: 2018, month: 8, mau: 9.07 },
	{ label: "July 2018", year: 2018, month: 7, mau: 8.75 },
	{ label: "June 2018", year: 2018, month: 6, mau: 8.54 },
	{ label: "May 2018", year: 2018, month: 5, mau: 8.39 },
	{ label: "April 2018", year: 2018, month: 4, mau: 9.25 },
	{ label: "March 2018", year: 2018, month: 3, mau: 11.34 },
	{ label: "February 2018", year: 2018, month: 2, mau: 12.24 },
	{ label: "January 2018", year: 2018, month: 1, mau: 12.23 },
	{ label: "December 2017", year: 2017, month: 12, mau: 10.91 },
	{ label: "November 2017", year: 2017, month: 11, mau: 10.28 },
	{ label: "October 2017", year: 2017, month: 10, mau: 10.94 },
	{ label: "September 2017", year: 2017, month: 9, mau: 11.34 },
	{ label: "August 2017", year: 2017, month: 8, mau: 11.98 },
	{ label: "July 2017", year: 2017, month: 7, mau: 12.09 },
	{ label: "June 2017", year: 2017, month: 6, mau: 11.98 },
	{ label: "May 2017", year: 2017, month: 5, mau: 11.9 },
	{ label: "April 2017", year: 2017, month: 4, mau: 12.55 },
	{ label: "March 2017", year: 2017, month: 3, mau: 12.38 },
	{ label: "February 2017", year: 2017, month: 2, mau: 12.88 },
	{ label: "January 2017", year: 2017, month: 1, mau: 12.58 },
	{ label: "December 2016", year: 2016, month: 12, mau: 10.94 },
	{ label: "November 2016", year: 2016, month: 11, mau: 10.53 },
	{ label: "October 2016", year: 2016, month: 10, mau: 10.66 },
	{ label: "September 2016", year: 2016, month: 9, mau: 10.32 },
	{ label: "August 2016", year: 2016, month: 8, mau: 11.11 },
	{ label: "July 2016", year: 2016, month: 7, mau: 11.3 },
	{ label: "June 2016", year: 2016, month: 6, mau: 10.7 },
	{ label: "May 2016", year: 2016, month: 5, mau: 10.84 },
	{ label: "April 2016", year: 2016, month: 4, mau: 12.03 },
	{ label: "March 2016", year: 2016, month: 3, mau: 12.14 },
	{ label: "February 2016", year: 2016, month: 2, mau: 12.04 },
	{ label: "January 2016", year: 2016, month: 1, mau: 11.7 },
	{ label: "December 2015", year: 2015, month: 12, mau: 12.08 },
	{ label: "November 2015", year: 2015, month: 11, mau: 11.55 },
	{ label: "October 2015", year: 2015, month: 10, mau: 11.6 },
	{ label: "September 2015", year: 2015, month: 9, mau: 11.39 },
	{ label: "August 2015", year: 2015, month: 8, mau: 11.44 },
	{ label: "July 2015", year: 2015, month: 7, mau: 10.55 },
	{ label: "June 2015", year: 2015, month: 6, mau: 11.01 },
	{ label: "May 2015", year: 2015, month: 5, mau: 10.16 },
	{ label: "April 2015", year: 2015, month: 4, mau: 9.34 },
	{ label: "March 2015", year: 2015, month: 3, mau: 8.57 },
	{ label: "February 2015", year: 2015, month: 2, mau: 7.68 },
	{ label: "January 2015", year: 2015, month: 1, mau: 7.49 },
	{ label: "December 2014", year: 2014, month: 12, mau: 5.87 },
	{ label: "November 2014", year: 2014, month: 11, mau: 4.72 },
	{ label: "October 2014", year: 2014, month: 10, mau: 4.27 },
	{ label: "September 2014", year: 2014, month: 9, mau: 4.19 },
	{ label: "August 2014", year: 2014, month: 8, mau: 4.26 },
	{ label: "July 2014", year: 2014, month: 7, mau: 3.4 },
	{ label: "June 2014", year: 2014, month: 6, mau: 2.69 },
	{ label: "May 2014", year: 2014, month: 5, mau: 2.72 },
	{ label: "April 2014", year: 2014, month: 4, mau: 2.52 },
	{ label: "March 2014", year: 2014, month: 3, mau: 2.25 },
	{ label: "February 2014", year: 2014, month: 2, mau: 1.91 },
	{ label: "January 2014", year: 2014, month: 1, mau: 1.78 },
	{ label: "December 2013", year: 2013, month: 12, mau: 1.5 },
	{ label: "November 2013", year: 2013, month: 11, mau: 0.96 },
	{ label: "October 2013", year: 2013, month: 10, mau: 0.89 },
	{ label: "September 2013", year: 2013, month: 9, mau: 0.89 },
	{ label: "August 2013", year: 2013, month: 8, mau: 0.83 },
	{ label: "July 2013", year: 2013, month: 7, mau: 0.66 },
	{ label: "June 2013", year: 2013, month: 6, mau: 0.58 },
	{ label: "May 2013", year: 2013, month: 5, mau: 0.6 },
	{ label: "April 2013", year: 2013, month: 4, mau: 0.51 },
	{ label: "March 2013", year: 2013, month: 3, mau: 0.51 },
	{ label: "February 2013", year: 2013, month: 2, mau: 0.56 },
	{ label: "January 2013", year: 2013, month: 1, mau: 0.52 },
	{ label: "December 2012", year: 2012, month: 12, mau: 0.45 },
	{ label: "November 2012", year: 2012, month: 11, mau: 0.45 },
	{ label: "October 2012", year: 2012, month: 10, mau: 0.34 },
	{ label: "September 2012", year: 2012, month: 9, mau: 0.51 },
	{ label: "August 2012", year: 2012, month: 8, mau: 0.5 },
	{ label: "July 2012", year: 2012, month: 7, mau: 0.03 },
].sort((a, b) => a.year - b.year || a.month - b.month);

// ===================== Cases-per-account helpers & setters =====================
function casesPerAccountFor(tsDate) {
	return cmpDate(tsDate, CASES_PER_ACCOUNT_CHANGE_DATE) < 0
		? CASES_PER_ACCOUNT_BEFORE
		: CASES_PER_ACCOUNT_AFTER;
}
function setCasesPerAccountMultipliers(
	beforeValue,
	afterValue,
	changeDate /* 'YYYY-MM-DD' */
) {
	CASES_PER_ACCOUNT_BEFORE = beforeValue;
	CASES_PER_ACCOUNT_AFTER = afterValue;
	CASES_PER_ACCOUNT_CHANGE_DATE = parseDate(changeDate);
}
function setNonPrimeShare(x) {
	if (typeof x !== "number" || x < 0 || x > 1)
		throw new Error("nonPrimeShare must be between 0 and 1");
	NON_PRIME_SHARE = x;
}

// ===================== Estimator =====================
function estimateTotals(toDateStr = null) {
	// Returns Map<caseName, absoluteCount>
	const totals = new Map();
	const lastMonth = MAU_MONTHS[MAU_MONTHS.length - 1];
	const defaultTo = monthEndUTC(lastMonth.year, lastMonth.month);
	const toDate = toDateStr ? parseDate(toDateStr) : defaultTo;

	for (const row of MAU_MONTHS) {
		const start = monthStartUTC(row.year, row.month);
		let end = monthEndUTC(row.year, row.month);
		if (cmpDate(start, toDate) > 0) break;
		if (cmpDate(end, toDate) > 0) end = toDate;

		const monthlyCases = row.mau * 1e6 * casesPerAccountFor(start);
		const ndays = Math.floor((end - start) / (24 * 3600 * 1000)) + 1;
		const daily = ndays > 0 ? monthlyCases / ndays : 0;

		for (
			let t = new Date(start.getTime());
			cmpDate(t, end) <= 0;
			t = addDays(t, 1)
		) {
			const { primeRates, nonPrimeRates, mode } = getDropsOn(toISODate(t));
			let primeWeight = 1.0,
				npWeight = 0.0;
			if (mode === "np-only") {
				primeWeight = 1.0 - NON_PRIME_SHARE; // e.g., 0.875
				npWeight = NON_PRIME_SHARE; // e.g., 0.125
			}
			// Compose per-day distribution
			const dist = new Map();
			for (const [c, p] of primeRates.entries()) {
				dist.set(c, (dist.get(c) || 0) + primeWeight * p);
			}
			for (const [c, p] of nonPrimeRates.entries()) {
				dist.set(c, (dist.get(c) || 0) + npWeight * p);
			}
			// Accumulate counts
			for (const [c, p] of dist.entries()) {
				totals.set(c, (totals.get(c) || 0) + daily * p);
			}
		}
	}
	return totals;
}

// ===================== UNBOXINGS (absolute counts) =====================
// Put this just after the CASES block.

const CASE_ALIASES = new Map([
	// normalize user-provided names -> our canonical names in CASES (when possible)
	["Winter Offensive Weapon Case", CASES.WINO], // we use "Winter Offensive Case"
	["Operation Phoenix Weapon Case", CASES.PHOEN], // we use "Operation Phoenix Case"
	["Huntsman Weapon Case", CASES.HUNT], // we use "Huntsman Case"
	["Operation Breakout Weapon Case", CASES.BRK], // we use "Operation Breakout Case"
	["Operation Vanguard Weapon Case", CASES.VANG], // we use "Operation Vanguard Case"
]);

function normalizeCaseName(name) {
	// If it's one of our canonical names already, keep it.
	for (const key of Object.values(CASES)) {
		if (key === name) return key;
	}
	// If we have an alias mapping, use it.
	if (CASE_ALIASES.has(name)) return CASE_ALIASES.get(name);
	// Otherwise, leave as-is (covers items we don't model in EVENTS, like Anubis Package, Fever, Gallery, etc.)
	return name;
}

// Raw unboxing counts as provided
const RAW_UNBOXINGS = [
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

// Normalized map
const UNBOXINGS = new Map(
	RAW_UNBOXINGS.map(([name, n]) => [normalizeCaseName(name), n])
);

// ===================== Pretty printing =====================
function fmtMillions(x) {
	return (x / 1e6).toLocaleString(undefined, {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	});
}
function printTotals(totalsMap, { lowerMult = 0.7, upperMult = 1.3 } = {}) {
	const rows = Array.from(totalsMap.entries())
		.map(([k, v]) => {
			const observed = UNBOXINGS.has(k) ? UNBOXINGS.get(k) : null;
			return {
				caseName: k,
				est: v,
				low: v * lowerMult,
				high: v * upperMult,
				observed,
			};
		})
		.sort((a, b) => b.est - a.est);

	const nameW = Math.max(4, ...rows.map((r) => r.caseName.length));
	const hdr = [
		"Case".padEnd(nameW),
		"Estimate (M)".padStart(14),
		"Lower end".padStart(18),
		"Higher end".padStart(20),
		"Observed Unboxings".padStart(26),
	].join("  ");
	const line = "-".repeat(hdr.length);

	console.log(hdr);
	console.log(line);
	for (const r of rows) {
		console.log(
			r.caseName.padEnd(nameW),
			"  ",
			fmtMillions(r.est).padStart(14),
			"  ",
			fmtMillions(r.low).padStart(16),
			"  ",
			fmtMillions(r.high).padStart(18),
			"  ",
			r.observed != null
				? fmtMillions(r.observed).padStart(22)
				: "N/A".padStart(20)
		);
	}
}

// ===================== Exports & CLI =====================
if (typeof module !== "undefined") {
	module.exports = {
		getDropsOn,
		estimateTotals,
		printTotals,
		setNonPrimeShare,
		setCasesPerAccountMultipliers,
		_defaults: {
			DATE_CACHE_RELEASE,
			DATE_NONPRIME_START,
			DATE_NONPRIME_END,
			PRE_CACHE_COMMON_SHARE,
			PRE_CACHE_RARE_SHARE,
			PRIME_COMMON_SHARE,
			PRIME_RARE_SHARE,
			CASES_PER_ACCOUNT_BEFORE,
			CASES_PER_ACCOUNT_AFTER,
			CASES_PER_ACCOUNT_CHANGE_DATE,
			NON_PRIME_SHARE,
		},
	};
}

if (require.main === module) {
	// Default run: CPAM = 2/2, NP share = 12.5%, through last MAU month
	const totals = estimateTotals();
	printTotals(totals);
}
