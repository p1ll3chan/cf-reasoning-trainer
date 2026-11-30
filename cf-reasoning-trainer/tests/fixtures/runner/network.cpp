#include <arpa/inet.h>
#include <cstdio>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
// Tries to reach the internet; inside the sandbox there is no network.
int main() {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  sockaddr_in addr{}; addr.sin_family = AF_INET; addr.sin_port = htons(80); inet_pton(AF_INET, "1.1.1.1", &addr.sin_addr);
  bool connected = fd >= 0 && connect(fd, reinterpret_cast<sockaddr*>(&addr), sizeof addr) == 0;
  std::puts(connected ? "connected" : "blocked");
}
