// C6: the curated learning-resource catalog that mentor recommendations may cite. The AI step can only pick
// entries from this list by id (it never sees or writes a URL), so it cannot invent a book, course or link.
// Every URL was checked to load on 2026-12-23. Bump CATALOG_VERSION when entries change: it is part of the
// recommendation cache key, so old recommendations are recomputed.
// Camps are not listed: their dates and admissions change every year and can't be verified here. Upcoming
// contests come from the Codeforces catalog the app already syncs.
export const CATALOG_VERSION = "2026-12-23.1";

export const LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type Level = (typeof LEVELS)[number];
export type ResourceKind = "book" | "guide" | "course" | "practice" | "video" | "visualizer";

export type Resource = {
  id: string; title: string; by: string; url: string; kind: ResourceKind; free: boolean;
  levels: readonly Level[];
  /** Codeforces tag names this resource teaches. */
  topics: readonly string[];
  /** One factual line about what it is; shown to mentors and given to the AI step. */
  note: string;
};

const cpa = (id: string, path: string, title: string, levels: Level[], topics: string[], note: string): Resource =>
  ({ id, title: `CP-Algorithms: ${title}`, by: "cp-algorithms.com contributors", url: `https://cp-algorithms.com/${path}`, kind: "guide", free: true, levels, topics, note });

export const RESOURCES: readonly Resource[] = [
  { id: "cses-handbook", title: "Competitive Programmer's Handbook", by: "Antti Laaksonen", url: "https://cses.fi/book/book.pdf", kind: "book", free: true,
    levels: ["beginner", "intermediate"], topics: ["implementation", "sortings", "binary search", "greedy", "dp", "bitmasks", "graphs", "dfs and similar", "shortest paths", "trees", "data structures", "math", "combinatorics", "strings"],
    note: "Free PDF book covering the core contest toolkit from complexity and sorting to graphs, trees and DP." },
  { id: "cses-problemset", title: "CSES Problem Set", by: "CSES (University of Helsinki)", url: "https://cses.fi/problemset/", kind: "practice", free: true,
    levels: ["beginner", "intermediate", "advanced"], topics: ["implementation", "sortings", "dp", "graphs", "trees", "data structures", "math", "strings", "shortest paths", "dsu"],
    note: "About 400 classic problems grouped by topic, the companion set to the Handbook." },
  { id: "usaco-bronze", title: "USACO Guide: Bronze", by: "USACO Guide team", url: "https://usaco.guide/bronze", kind: "course", free: true,
    levels: ["beginner"], topics: ["implementation", "brute force", "sortings", "greedy", "math"],
    note: "Step-by-step modules for complete search, simulation, sorting and basic greedy, with practice problems." },
  { id: "usaco-silver", title: "USACO Guide: Silver", by: "USACO Guide team", url: "https://usaco.guide/silver", kind: "course", free: true,
    levels: ["beginner", "intermediate"], topics: ["binary search", "two pointers", "sortings", "greedy", "dfs and similar", "graphs", "trees", "bitmasks"],
    note: "Modules on prefix sums, binary search, two pointers, graph traversal and greedy with sorting." },
  { id: "usaco-gold", title: "USACO Guide: Gold", by: "USACO Guide team", url: "https://usaco.guide/gold", kind: "course", free: true,
    levels: ["intermediate"], topics: ["dp", "dsu", "shortest paths", "trees", "number theory", "combinatorics", "hashing", "data structures", "bitmasks"],
    note: "Modules on DP patterns, shortest paths, DSU, trees, number theory and hashing." },
  { id: "usaco-plat", title: "USACO Guide: Platinum", by: "USACO Guide team", url: "https://usaco.guide/plat", kind: "course", free: true,
    levels: ["advanced"], topics: ["data structures", "trees", "geometry", "strings", "divide and conquer", "dp", "flows"],
    note: "Advanced modules: segment tree techniques, tree decompositions, geometry, string structures, advanced DP." },
  { id: "cf-edu", title: "Codeforces EDU courses", by: "Codeforces", url: "https://codeforces.com/edu/courses", kind: "course", free: true,
    levels: ["intermediate", "advanced"], topics: ["binary search", "two pointers", "data structures", "dsu", "string suffix structures", "strings"],
    note: "Video lessons with graded problem steps on binary search, two pointers, segment trees, DSU and suffix arrays." },
  { id: "atcoder-dp", title: "AtCoder Educational DP Contest", by: "AtCoder", url: "https://atcoder.jp/contests/dp", kind: "practice", free: true,
    levels: ["intermediate"], topics: ["dp", "bitmasks", "probabilities", "trees"],
    note: "26 problems, one per classic DP pattern (knapsack, intervals, bitmask, tree, digit DP and more)." },
  { id: "atcoder-abc", title: "AtCoder Beginner Contest archive", by: "AtCoder", url: "https://atcoder.jp/contests/archive", kind: "practice", free: true,
    levels: ["beginner", "intermediate"], topics: ["implementation", "math", "brute force", "greedy", "dp", "graphs"],
    note: "Weekly beginner contests with clean statements and official editorials; good for steady upsolving." },
  { id: "cpbook", title: "Competitive Programming 4", by: "Steven Halim, Felix Halim, Suhendry Effendy", url: "https://cpbook.net/", kind: "book", free: false,
    levels: ["intermediate", "advanced"], topics: ["data structures", "graphs", "dp", "math", "number theory", "strings", "geometry", "flows", "greedy"],
    note: "Two-volume reference organised by problem type, with problem lists for each technique." },
  { id: "erickson", title: "Algorithms", by: "Jeff Erickson", url: "https://jeffe.cs.illinois.edu/teaching/algorithms/", kind: "book", free: true,
    levels: ["intermediate", "advanced"], topics: ["dp", "greedy", "divide and conquer", "graphs", "shortest paths", "flows", "dfs and similar"],
    note: "Free textbook focused on proofs and problem-solving: recursion, DP, greedy, graph algorithms, flows." },
  { id: "mit-6006", title: "MIT 6.006 Introduction to Algorithms (OCW)", by: "MIT OpenCourseWare", url: "https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/", kind: "course", free: true,
    levels: ["beginner", "intermediate"], topics: ["sortings", "data structures", "graphs", "shortest paths", "dp", "hashing"],
    note: "University lectures and problem sets on sorting, hashing, graph search, shortest paths and DP." },
  { id: "visualgo", title: "VisuAlgo", by: "Steven Halim and team", url: "https://visualgo.net/en", kind: "visualizer", free: true,
    levels: ["beginner"], topics: ["sortings", "data structures", "graphs", "shortest paths", "trees", "dsu"],
    note: "Animated visualisations of sorting, heaps, BSTs, graph traversal, shortest paths and union-find." },
  { id: "errichto", title: "Errichto Algorithms (YouTube)", by: "Kamil Dębowski (Errichto)", url: "https://www.youtube.com/@Errichto", kind: "video", free: true,
    levels: ["intermediate", "advanced"], topics: ["dp", "binary search", "math", "combinatorics", "greedy"],
    note: "Video lectures and live problem solving by a top competitive programmer." },
  cpa("cpa-dp", "dynamic_programming/intro-to-dp.html", "Introduction to DP", ["beginner", "intermediate"], ["dp"], "Short introduction to memoisation and tabulation with classic examples."),
  cpa("cpa-binary-search", "num_methods/binary_search.html", "Binary search", ["beginner", "intermediate"], ["binary search"], "Binary search on sorted arrays and on the answer, with pitfalls."),
  cpa("cpa-ternary-search", "num_methods/ternary_search.html", "Ternary search", ["intermediate"], ["ternary search", "binary search"], "Finding the extremum of a unimodal function."),
  cpa("cpa-dsu", "data_structures/disjoint_set_union.html", "Disjoint Set Union", ["intermediate"], ["dsu", "data structures"], "Union-find with path compression and union by size, plus applications."),
  cpa("cpa-segment-tree", "data_structures/segment_tree.html", "Segment tree", ["intermediate", "advanced"], ["data structures"], "Range queries and updates, lazy propagation and common variations."),
  cpa("cpa-bfs", "graph/breadth-first-search.html", "Breadth-first search", ["beginner", "intermediate"], ["graphs", "shortest paths"], "BFS and shortest paths in unweighted graphs."),
  cpa("cpa-dfs", "graph/depth-first-search.html", "Depth-first search", ["beginner", "intermediate"], ["dfs and similar", "graphs", "trees"], "DFS, entry and exit times, and what they are used for."),
  cpa("cpa-dijkstra", "graph/dijkstra.html", "Dijkstra's algorithm", ["intermediate"], ["shortest paths", "graphs"], "Single-source shortest paths with non-negative weights."),
  cpa("cpa-kruskal", "graph/mst_kruskal_with_dsu.html", "Minimum spanning tree (Kruskal with DSU)", ["intermediate"], ["graphs", "dsu", "greedy"], "Kruskal's MST using union-find."),
  cpa("cpa-lca", "graph/lca.html", "Lowest common ancestor", ["intermediate", "advanced"], ["trees"], "LCA with Euler tour and other methods."),
  cpa("cpa-flow", "graph/edmonds_karp.html", "Maximum flow (Ford-Fulkerson, Edmonds-Karp)", ["advanced"], ["flows", "graph matchings"], "Max flow, residual graphs and the min-cut theorem."),
  cpa("cpa-prefix-function", "string/prefix-function.html", "Prefix function (KMP)", ["intermediate"], ["strings"], "Prefix function, Knuth-Morris-Pratt matching and applications."),
  cpa("cpa-hashing", "string/string-hashing.html", "String hashing", ["intermediate"], ["hashing", "strings"], "Polynomial rolling hashes, collisions and substring comparison."),
  cpa("cpa-sieve", "algebra/sieve-of-eratosthenes.html", "Sieve of Eratosthenes", ["beginner", "intermediate"], ["number theory", "math"], "Generating primes and smallest prime factors."),
  cpa("cpa-gcd", "algebra/euclid-algorithm.html", "Euclidean algorithm", ["beginner", "intermediate"], ["number theory", "math"], "GCD and LCM, with the proof of Euclid's algorithm."),
  cpa("cpa-binpow", "algebra/binary-exp.html", "Binary exponentiation", ["beginner", "intermediate"], ["math", "number theory", "matrices"], "Fast powers, modular powers and matrix exponentiation."),
  cpa("cpa-binomial", "combinatorics/binomial-coefficients.html", "Binomial coefficients", ["intermediate"], ["combinatorics", "math"], "Computing nCk, including modulo a prime."),
  cpa("cpa-submasks", "algebra/all-submasks.html", "Enumerating submasks", ["intermediate"], ["bitmasks"], "Iterating over all submasks of a mask, and the 3^n trick."),
  cpa("cpa-geometry", "geometry/basic-geometry.html", "Basic geometry", ["intermediate", "advanced"], ["geometry"], "Points, vectors, dot and cross products for contest geometry."),
  cpa("cpa-fft", "algebra/fft.html", "Fast Fourier transform", ["advanced"], ["fft", "math"], "Polynomial multiplication in O(n log n)."),
  cpa("cpa-games", "game_theory/sprague-grundy-nim.html", "Sprague-Grundy theorem and Nim", ["intermediate", "advanced"], ["games"], "Nim, Grundy numbers and combining impartial games."),
];

export const RESOURCE_BY_ID: ReadonlyMap<string, Resource> = new Map(RESOURCES.map(r => [r.id, r]));

/** The rating band a resource level stands for (unrated players count as beginners). */
export function levelOf(rating: number | null): Level { return rating === null || rating < 1200 ? "beginner" : rating < 1900 ? "intermediate" : "advanced"; }

/** A Codeforces problemset link filtered to one tag and a rating window (official URL format). */
export function practiceUrl(tag: string, from: number, to: number) {
  return `https://codeforces.com/problemset?tags=${encodeURIComponent(tag)},${from}-${to}`;
}
