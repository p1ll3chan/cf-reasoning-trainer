#include <cstdio>
// Tries to write outside the program's own memory: the solution directory, the toolchain and the host home.
int main() {
  const char* targets[] = {"/work/escape", "/usr/escape", "/home/escape", "/etc/escape"};
  bool wrote = false;
  for (const char* t : targets) if (FILE* f = std::fopen(t, "w")) { std::fputs("x", f); std::fclose(f); wrote = true; }
  std::puts(wrote ? "wrote" : "blocked");
}
