# Keeper coverage audit — 13 Dec 2026 22:27 CET

Thomas asked whether AZ–ADO is an exception. Read-only audit of restored encrypted cache seven-history-v2-49165964927-1, 2109 stored records, 2088 distinct matches in the active historical windows across seven leagues (current and previous season, as selected by existing code). No predictions or changes to cache/main. Source: https://github.com/vsdhthomas-droid/eredivisie-poule-assistent/actions/runs/49166115813 . 15 catalogue/calendar calls, no fresh player statistics requested. Aggregate results only.

| League | Active history | Player records present | Missing keeper among matches with players | Remaining after current model 5 verified-zero rule |
|---|---:|---:|---:|---:|
| NL |271|271|11|2|
| DE |273|273|14|4|
| EN |303|303|16|2|
| CH |357|354|26|3|
| ES |304|302|21|0|
| IT |303|303|21|5|
| FR |277|277|16|4|
| Total |2088|2083|125|20|

Missing keeper among available player records: 125 matches, 128 team-match values; 106 verified zero by existing model 5 full-match-zero-1 evidence, 22 remain unresolved across 20 matches. Five separate matches lack player records. 20 matches have incomplete keeper-minute coverage, 106 have a missing numeric keeper value; these reasons overlap in one match. 62 upcoming fixtures, 496 potential windows, 74 too short, 422 sufficiently long. Model 7 normalKeeper input blocked in 227/422 windows (208 with missing keeper despite players available); 44/62 fixtures have at least one blocked sufficient window. Model 5 keeper input blocked in 68/422, 17/62 fixtures; includes missing player records. No missing xG/xGOT in sufficiently long windows. 34 windows in 8 fixtures lack player data. These are input gates, not full model 6/7 eligibility; current confirmed lineups and individual starter profiles were not assessed in this audit.

Recommendation to Thomas/Dot: do not prioritize a third provider solely for AZ–ADO. Consider approval for applying existing independently checked zero derivation to the historical typical keeper input of model 7, preserving evidence and model isolation until approved. Focus remaining 22 unresolved values, five missing player histories, lineup timing and starter profiles. No model change or publication performed. Full 57-choice coverage remains unproven.
