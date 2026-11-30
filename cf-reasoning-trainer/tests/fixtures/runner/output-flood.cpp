#include <cstdio>
int main() { static char line[1024]; for (int i = 0; i < 1023; i++) line[i] = 'x'; line[1023] = '\n'; for (;;) std::fwrite(line, 1, sizeof line, stdout); }
