---
target: miniprogram/pages/index/index.wxml
total_score: 23
max_score: 40
na_heuristics: 
p0_count: 1
p1_count: 5
target_identity: "file:/Users/yunqi/Documents/develop/mvp/miniprogram/pages/index/index.wxml"
target_fingerprint: "sha256:6b11be6ea7fbc16c327567cd0d9ee6ed63a29c2fb2e0486b89b287ae314d18e0"
target_path: /Users/yunqi/Documents/develop/mvp/miniprogram/pages/index/index.wxml
timestamp: 2026-12-23T10-35-41Z
slug: miniprogram-pages-index-index-wxml
---
# themvpis · Design Critique & Technical Audit (T1 柠檬 GOAT 标准版)

## Design Health Score (Nielsen 10, 23/40 Acceptable)
1 Visibility of System Status 3; 2 Match System/Real World 3; 3 User Control and Freedom 3; 4 Consistency and Standards 2; 5 Error Prevention 2; 6 Recognition Rather Than Recall 2; 7 Flexibility and Efficiency 2; 8 Aesthetic and Minimalist Design 3; 9 Error Recovery 1; 10 Help and Documentation 2. Total 23/40.

## Technical Audit Health Score (14/20 Good)
Accessibility 3/4; Performance 2/4; Appearance & Theming 3/4; Platform Conformance 3/4; Adaptivity 3/4.

## Design Specificity Verdict
Product-authored (B+), not category-interchangeable: GOAT #1 jersey badge, z-index 0 half-court linework, snake draft path, strike-through exit preserving points, 8-button scoring sheet, GLOSSARY vocabulary, shared poster tokens. Dilution: lemon yellow #ffe14d means selected/turn yet also decorates random stat cells and all four captain cards. Detector returned [] but WXSS/WXML are unsupported extensions — a blind spot, not clean; static checks found the real issues.

## Cognitive Load
5/8 failures (single focus, chunking, one thing at a time, minimal choices, working memory). 8-button scoring sheet exceeds Cowan's ≤4; group labels aria-only; +3 and +犯规 both pale peach; sheet closes after each tap.

## Strengths
1. Field-scoring core (tap player → 8-key sheet, big tabular score, strike-through exit retaining points, one-tap undo, honest end-match confirm).
2. Coherent authored visual world (tokens shared with poster, no dark LED/glass).
3. Domain discipline from GLOSSARY and backend rules surfaced as inline copy.

## Priority Issues
[P0] Raw technical errors and dead-end recovery on evaluation detail — SDK message verbatim, retry wraps vertically, no back route; happy-path detail unscreenshotted. /harden
[P1] 1.5s fixed polling (utils/realtime.js) vs documented watch/backoff; getMatch full players.get() per poll; listPlayers 2N+1 queries; full setData churn. /optimize
[P1] 8-button scoring sheet overloads working memory and blurs score vs foul; sheet closes after each tap; aria-only group labels. /distill + /clarify
[P1] 8 foreground/background pairs at 4.05–4.44:1 fail WCAG AA 4.5:1 (index.wxss:27, session.wxss:27,32,45-47, match.wxss:40, app.wxss:122). /colorize
[P1] Avatar-only chips hide player identity in captain draft; 72rpx magnets and 58rpx half-star targets below 88rpx floor. /clarify + /adapt
[P1] profile-drawer missing apply-shared/addGlobalClass → global u-btn-primary, u-jersey, u-icon-close not applied; .avatar-btn::after hairline missing. /normalize + /polish
[P2] Yellow semantic dilution (decorative stat cells + all captain cards); safe-area shorthand overrides on match .bar and .sheet; session.wxss:1 lacks fallback. /colorize + /adapt
[P3] Dead CSS/tokens/handlers and duplicate drifted tokens.js (teamA #c2410c vs --team-a #ff7a29); tabBar icon/text color drift; fixed-rpx type ignores system font scale; poster canvas CSS height fixed.

## Persona Red Flags
Casey: 3 taps per score, 8 equal buttons under glare, FAB overlaps session rows, top-only refresh/share.
Jordan: avatar-only "阿" ambiguity, double-highlighted D in snake path, three names for one surface, raw SDK error with no back route.
Sam: 72rpx magnets / 58rpx star halves, drawer × unstyled, aria-role=button on non-interactive magnets, color-only state separation.

## Questions to Consider
1. If #ffe14d is strictly "your turn / selected," what do the home stat cells and captain cards lose?
2. Should +1/+2/+3 be the default scoring mode with 犯规 a deliberate mode switch instead of 8 equal peers?
3. Should a courtside scorer have to tap the same player twice for two consecutive buckets?
