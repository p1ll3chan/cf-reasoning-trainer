#include <bits/stdc++.h>
// Allocates and touches 512 MB that depends on the input, so the optimizer cannot remove it.
int main() {
  long long a, b; std::cin >> a >> b;
  std::vector<std::vector<char>> blocks;
  long long total = 0;
  for (int i = 0; i < 512; i++) { blocks.emplace_back(1 << 20, char(a + i)); total += blocks.back()[b & 1023]; }
  std::cout << total << "\n";
}
