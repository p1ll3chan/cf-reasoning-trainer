// U6 default sheets. Lists come from their publishers' own data files, read 2026-12-20:
// AtCoder Boot camp for Beginners: kenkoooo.com/atcoder/static_data/courses/boot_camp_for_beginners.json (AtCoder Problems).
// Blind 75 and NeetCode 150: github.com/neetcode-gh/leetcode .problemSiteData.json (NeetCode).
// S4 (2026-12-20), read once and stored in shared/sheet-data/:
// Striver's A2Z DSA Sheet: Codolio's public sheet API (node.codolio.com .../get-sheet-data-by-slug/strivers-a2z-dsa-sheet), 455 entries, 414 unique links.
// Striver's SDE Sheet: LeetCode's public list eeudwo2i (graphql favoriteQuestionList), 117 problems.
// AtCoder typical90: atcoder.jp/contests/typical90/tasks, 90 tasks with their star difficulty.
// AOJ PCK: pro-ktmr.github.io/aoj-pck/list.txt, 252 preliminary and 314 final problems (split in two: a sheet holds at most 500).
// Only titles and links are kept; statements stay on their sites.
import type { SheetColor } from "./practice";
import STRIVER_A2Z from "./sheet-data/striver-a2z.json";
import STRIVER_SDE from "./sheet-data/striver-sde.json";
import TYPICAL90 from "./sheet-data/atcoder-typical90.json";
import PCK_PRELIMS from "./sheet-data/pck-prelims.json";
import PCK_FINALS from "./sheet-data/pck-finals.json";

export type SheetTemplate = { id: string; title: string; by: string; sourceUrl: string; description: string; color: SheetColor; wallpaper: string; sticker: string;
  rows: Array<{ title: string; link: string; note: string }> };

const LC = "https://leetcode.com/problems/";
// "*" marks a NeetCode 150 problem that is also in Blind 75.
const NEETCODE = `
# Arrays & Hashing
*Contains Duplicate|contains-duplicate
*Valid Anagram|valid-anagram
*Two Sum|two-sum
*Group Anagrams|group-anagrams
*Top K Frequent Elements|top-k-frequent-elements
*Product of Array Except Self|product-of-array-except-self
Valid Sudoku|valid-sudoku
*Encode and Decode Strings|encode-and-decode-strings
*Longest Consecutive Sequence|longest-consecutive-sequence
# Two Pointers
*Valid Palindrome|valid-palindrome
Two Sum II Input Array Is Sorted|two-sum-ii-input-array-is-sorted
*3Sum|3sum
*Container With Most Water|container-with-most-water
Trapping Rain Water|trapping-rain-water
# Sliding Window
*Best Time to Buy and Sell Stock|best-time-to-buy-and-sell-stock
*Longest Substring Without Repeating Characters|longest-substring-without-repeating-characters
*Longest Repeating Character Replacement|longest-repeating-character-replacement
Permutation in String|permutation-in-string
*Minimum Window Substring|minimum-window-substring
Sliding Window Maximum|sliding-window-maximum
# Stack
*Valid Parentheses|valid-parentheses
Min Stack|min-stack
Evaluate Reverse Polish Notation|evaluate-reverse-polish-notation
Generate Parentheses|generate-parentheses
Daily Temperatures|daily-temperatures
Car Fleet|car-fleet
Largest Rectangle in Histogram|largest-rectangle-in-histogram
# Binary Search
Binary Search|binary-search
Search a 2D Matrix|search-a-2d-matrix
Koko Eating Bananas|koko-eating-bananas
*Find Minimum in Rotated Sorted Array|find-minimum-in-rotated-sorted-array
*Search in Rotated Sorted Array|search-in-rotated-sorted-array
Time Based Key Value Store|time-based-key-value-store
Median of Two Sorted Arrays|median-of-two-sorted-arrays
# Linked List
*Reverse Linked List|reverse-linked-list
*Merge Two Sorted Lists|merge-two-sorted-lists
*Reorder List|reorder-list
*Remove Nth Node From End of List|remove-nth-node-from-end-of-list
Copy List With Random Pointer|copy-list-with-random-pointer
Add Two Numbers|add-two-numbers
*Linked List Cycle|linked-list-cycle
Find the Duplicate Number|find-the-duplicate-number
LRU Cache|lru-cache
*Merge K Sorted Lists|merge-k-sorted-lists
Reverse Nodes in K Group|reverse-nodes-in-k-group
# Trees
*Invert Binary Tree|invert-binary-tree
*Maximum Depth of Binary Tree|maximum-depth-of-binary-tree
Diameter of Binary Tree|diameter-of-binary-tree
Balanced Binary Tree|balanced-binary-tree
*Same Tree|same-tree
*Subtree of Another Tree|subtree-of-another-tree
*Lowest Common Ancestor of a Binary Search Tree|lowest-common-ancestor-of-a-binary-search-tree
*Binary Tree Level Order Traversal|binary-tree-level-order-traversal
Binary Tree Right Side View|binary-tree-right-side-view
Count Good Nodes in Binary Tree|count-good-nodes-in-binary-tree
*Validate Binary Search Tree|validate-binary-search-tree
*Kth Smallest Element in a BST|kth-smallest-element-in-a-bst
*Construct Binary Tree from Preorder and Inorder Traversal|construct-binary-tree-from-preorder-and-inorder-traversal
*Binary Tree Maximum Path Sum|binary-tree-maximum-path-sum
*Serialize and Deserialize Binary Tree|serialize-and-deserialize-binary-tree
# Tries
*Implement Trie Prefix Tree|implement-trie-prefix-tree
*Design Add and Search Words Data Structure|design-add-and-search-words-data-structure
*Word Search II|word-search-ii
# Heap / Priority Queue
Kth Largest Element in a Stream|kth-largest-element-in-a-stream
Last Stone Weight|last-stone-weight
K Closest Points to Origin|k-closest-points-to-origin
Kth Largest Element in an Array|kth-largest-element-in-an-array
Task Scheduler|task-scheduler
Design Twitter|design-twitter
*Find Median From Data Stream|find-median-from-data-stream
# Backtracking
Subsets|subsets
*Combination Sum|combination-sum
Permutations|permutations
Subsets II|subsets-ii
Combination Sum II|combination-sum-ii
*Word Search|word-search
Palindrome Partitioning|palindrome-partitioning
Letter Combinations of a Phone Number|letter-combinations-of-a-phone-number
N Queens|n-queens
# Graphs
*Number of Islands|number-of-islands
*Clone Graph|clone-graph
Max Area of Island|max-area-of-island
*Pacific Atlantic Water Flow|pacific-atlantic-water-flow
Surrounded Regions|surrounded-regions
Rotting Oranges|rotting-oranges
Walls and Gates|walls-and-gates
*Course Schedule|course-schedule
Course Schedule II|course-schedule-ii
Redundant Connection|redundant-connection
*Number of Connected Components in an Undirected Graph|number-of-connected-components-in-an-undirected-graph
*Graph Valid Tree|graph-valid-tree
Word Ladder|word-ladder
# Advanced Graphs
Reconstruct Itinerary|reconstruct-itinerary
Min Cost to Connect All Points|min-cost-to-connect-all-points
Network Delay Time|network-delay-time
Swim in Rising Water|swim-in-rising-water
*Alien Dictionary|alien-dictionary
Cheapest Flights Within K Stops|cheapest-flights-within-k-stops
# 1-D Dynamic Programming
*Climbing Stairs|climbing-stairs
Min Cost Climbing Stairs|min-cost-climbing-stairs
*House Robber|house-robber
*House Robber II|house-robber-ii
*Longest Palindromic Substring|longest-palindromic-substring
*Palindromic Substrings|palindromic-substrings
*Decode Ways|decode-ways
*Coin Change|coin-change
*Maximum Product Subarray|maximum-product-subarray
*Word Break|word-break
*Longest Increasing Subsequence|longest-increasing-subsequence
Partition Equal Subset Sum|partition-equal-subset-sum
# 2-D Dynamic Programming
*Unique Paths|unique-paths
*Longest Common Subsequence|longest-common-subsequence
Best Time to Buy and Sell Stock with Cooldown|best-time-to-buy-and-sell-stock-with-cooldown
Coin Change II|coin-change-ii
Target Sum|target-sum
Interleaving String|interleaving-string
Longest Increasing Path in a Matrix|longest-increasing-path-in-a-matrix
Distinct Subsequences|distinct-subsequences
Edit Distance|edit-distance
Burst Balloons|burst-balloons
Regular Expression Matching|regular-expression-matching
# Greedy
*Maximum Subarray|maximum-subarray
*Jump Game|jump-game
Jump Game II|jump-game-ii
Gas Station|gas-station
Hand of Straights|hand-of-straights
Merge Triplets to Form Target Triplet|merge-triplets-to-form-target-triplet
Partition Labels|partition-labels
Valid Parenthesis String|valid-parenthesis-string
# Intervals
*Insert Interval|insert-interval
*Merge Intervals|merge-intervals
*Non Overlapping Intervals|non-overlapping-intervals
*Meeting Rooms|meeting-rooms
*Meeting Rooms II|meeting-rooms-ii
Minimum Interval to Include Each Query|minimum-interval-to-include-each-query
# Math & Geometry
*Rotate Image|rotate-image
*Spiral Matrix|spiral-matrix
*Set Matrix Zeroes|set-matrix-zeroes
Happy Number|happy-number
Plus One|plus-one
Pow(x, n)|powx-n
Multiply Strings|multiply-strings
Detect Squares|detect-squares
# Bit Manipulation
Single Number|single-number
*Number of 1 Bits|number-of-1-bits
*Counting Bits|counting-bits
*Reverse Bits|reverse-bits
*Missing Number|missing-number
*Sum of Two Integers|sum-of-two-integers
Reverse Integer|reverse-integer
`;

const BOOTCAMP: Record<string, string> = {
  "Easy 100": "abc139_b abc156_c codefestival_2016_qualB_b sumitb2019_b abc121_b panasonic2020_b abc157_b abc086_b abc074_b abc088_b abc068_b abc160_c agc014_a abc161_c abc132_c abc142_c abc138_c abc122_b abc094_b abc116_b abc149_c agc027_a abc092_b hitachi2020_b abc150_c abc153_d abc158_b abc081_b abc114_b abc108_b abc063_b abc052_b abc084_b abc087_b abc071_b abc127_c abc141_c abc123_b abc134_c agc002_a abc152_c abc118_b abc044_b abc124_c abc090_b agc024_a abc079_b abc139_c abc062_b abc059_b abc083_b abc140_c abc061_b abc109_b abc133_b abc093_b abc158_c abc113_b abc104_b abc050_b abc103_b abc049_b abc148_d abc058_b abc053_b agc003_a abc155_c abc128_b agc037_a sumitb2019_c abc042_b abc097_b agc021_a arc096_a abc115_c abc151_c agc012_a abc136_c agc041_a abc144_c abc100_c agc019_a arc090_a abc135_c abc100_b abc106_c abc103_c abc091_b arc088_a abc055_b abc145_c abc120_c ddcc2020_qual_b abc079_c arc094_a code_festival_2017_qualc_b abc121_c agc004_a abc046_b codefestival_2016_qualA_b",
  "Medium 100": "abc065_b agc029_a agc040_a abc066_b abc139_d abc075_b abc098_b abc064_c abc060_b arc082_a abc057_b abc107_b arc089_a abc096_c keyence2019_b arc075_a arc073_a abc088_c diverta2019_b abc073_c abc159_d abc126_c abc157_c agc015_a arc086_a agc013_a agc006_a abc154_d abc082_b arc091_a arc080_a abc085_c abc043_b arc099_a abc131_c abc109_c abc116_c code_festival_2017_qualb_b yahoo_procon2019_qual_c abc117_c agc016_a agc015_b arc070_a arc077_a arc069_a cf17_final_b agc017_a abc130_c arc081_a abc133_c arc095_a abc131_d arc093_a agc011_a arc079_a keyence2020_c abc137_c agc034_a arc082_b abc089_c abc158_d abc118_c abc047_b arc087_a agc028_a agc009_a abc045_b agc007_a abc123_c agc008_a arc078_a abc070_c panasonic2020_c arc071_a abc149_d arc098_a arc085_a agc039_a arc076_a agc031_a arc063_a arc059_a agc032_a abc143_d agc022_a agc035_a keyence2019_c arc068_a agc002_b abc122_c abc051_b abc144_d abc128_c abc146_c abc061_c abc129_c codefestival_2016_final_b caddi2018_a code_festival_2017_quala_b arc103_a",
  "Hard 100": "abc136_d jsc2019_qual_b agc043_a abc048_b abc141_d abc076_c abc127_d abc148_e abc054_b abc130_d abc142_d nikkei2019_2_qual_b sumitb2019_d abc057_c abc125_d abc160_d diverta2019_c abc051_c arc080_b abc113_c arc095_b abc110_c arc065_a keyence2020_b abc084_c codefestival_2016_qualC_b abc138_d arc101_a agc011_b agc018_a abc134_d arc067_a abc133_d arc066_a abc085_d agc036_a ddcc2020_qual_c abc151_d tenka1_2019_c code_festival_2017_qualc_c arc102_a abc064_d abc079_d abc147_c abc084_d agc005_a abc161_d abc153_e abc156_d abc088_d abc145_d abc112_d diverta2019_2_b abc160_e arc067_b apc001_b agc023_a diverta2019_d abc114_c abc152_d codefestival_2016_qualA_c abc129_d arc058_a abc075_c arc068_b agc034_b abc115_d panasonic2020_d tenka1_2018_c arc084_a arc100_a tenka1_2017_c abc099_c caddi2018_b abc140_d arc061_a agc038_a arc097_a abc124_d arc091_b arc064_a nikkei2019_qual_c agc033_a abc080_c abc112_c arc081_b abc157_d abc121_d sumitb2019_e abc126_d abc146_d agc014_b abc070_d abc132_d abc147_d abc109_d abc105_c code_festival_2017_quala_c agc003_b apc001_c",
};

function neetcode(blindOnly: boolean) {
  const rows: SheetTemplate["rows"] = [];
  let pattern = "";
  for (const line of NEETCODE.trim().split("\n")) {
    if (line.startsWith("# ")) { pattern = line.slice(2); continue; }
    const blind = line.startsWith("*");
    if (blindOnly && !blind) continue;
    const [title, slug] = line.replace(/^\*/, "").split("|");
    rows.push({ title, link: `${LC}${slug}/`, note: pattern });
  }
  return rows;
}
function bootcamp() {
  return Object.entries(BOOTCAMP).flatMap(([set, ids]) => ids.split(" ").map(id => {
    const contest = id.slice(0, id.lastIndexOf("_"));
    return { title: id, link: `https://atcoder.jp/contests/${contest}/tasks/${id}`, note: set };
  }));
}

export const SHEET_TEMPLATES: SheetTemplate[] = [
  { id: "blind-75", title: "Blind 75", by: "Blind (Yangshun Tay), list as published by NeetCode", sourceUrl: "https://neetcode.io/practice", color: "pink", wallpaper: "dots", sticker: "fire",
    description: "The classic 75 interview problems across 18 patterns.", rows: neetcode(true) },
  { id: "neetcode-150", title: "NeetCode 150", by: "NeetCode", sourceUrl: "https://neetcode.io/practice", color: "sky", wallpaper: "grid", sticker: "rocket",
    description: "Blind 75 plus 75 more, grouped by pattern.", rows: neetcode(false) },
  { id: "atcoder-bootcamp", title: "AtCoder Boot camp for Beginners", by: "AtCoder Problems (kenkoooo)", sourceUrl: "https://kenkoooo.com/atcoder/#/training/Boot%20camp%20for%20Beginners",
    color: "green", wallpaper: "lambda", sticker: "target", description: "300 AtCoder problems in Easy, Medium and Hard sets of 100.", rows: bootcamp() },
  { id: "striver-a2z", title: "Striver's A2Z DSA Sheet", by: "Striver (takeUforward), list as published on Codolio", sourceUrl: "https://codolio.com/question-tracker/sheet/strivers-a2z-dsa-sheet",
    color: "amber", wallpaper: "stripes", sticker: "brain", description: "DSA from the basics to advanced, step by step: arrays, binary search, DP, graphs and more.", rows: STRIVER_A2Z },
  { id: "striver-sde", title: "Striver's SDE Sheet", by: "Striver (takeUforward), LeetCode list", sourceUrl: "https://leetcode.com/problem-list/eeudwo2i/",
    color: "violet", wallpaper: "dots", sticker: "bolt", description: "The most asked interview problems, on LeetCode.", rows: STRIVER_SDE },
  { id: "atcoder-typical90", title: "AtCoder Typical 90", by: "AtCoder (E869120)", sourceUrl: "https://atcoder.jp/contests/typical90/tasks",
    color: "sky", wallpaper: "lambda", sticker: "star", description: "90 typical problems that teach one idea each, rated ★2 to ★7.", rows: TYPICAL90 },
  { id: "pck-prelims", title: "The Unknown Sheet: PCK Preliminaries", by: "AOJ PCK problem list (pro-ktmr)", sourceUrl: "https://pro-ktmr.github.io/aoj-pck/",
    color: "paper", wallpaper: "waves", sticker: "coffee", description: "Japanese high-school contest (PCK) preliminary problems on Aizu Online Judge, easiest level first. Statements in Japanese.", rows: PCK_PRELIMS },
  { id: "pck-finals", title: "The Unknown Sheet: PCK Finals", by: "AOJ PCK problem list (pro-ktmr)", sourceUrl: "https://pro-ktmr.github.io/aoj-pck/",
    color: "pink", wallpaper: "waves", sticker: "trophy", description: "PCK final-round problems on Aizu Online Judge, easiest level first. Statements in Japanese.", rows: PCK_FINALS },
];
export function sheetTemplate(id: string) { return SHEET_TEMPLATES.find(t => t.id === id); }
