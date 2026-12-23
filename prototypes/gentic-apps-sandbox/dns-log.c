// LD_PRELOAD shim: logs every host name a process resolves through libc to $GASB_DNS_LOG, so
// a browser's DNS lookups can be seen without root. Used for WebKitGTK, which keeps no log.
//   gcc -shared -fPIC -O2 -o dns-log.so dns-log.c -ldl
#define _GNU_SOURCE
#include <dlfcn.h>
#include <netdb.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

int getaddrinfo(const char *node, const char *service, const struct addrinfo *hints, struct addrinfo **res) {
  static int (*real)(const char *, const char *, const struct addrinfo *, struct addrinfo **);
  if (!real) real = dlsym(RTLD_NEXT, "getaddrinfo");
  const char *path = getenv("GASB_DNS_LOG");
  if (path && node) {
    FILE *file = fopen(path, "a");
    if (file) {
      fprintf(file, "%ld pid=%d getaddrinfo %s\n", (long)time(NULL), (int)getpid(), node);
      fclose(file);
    }
  }
  return real(node, service, hints, res);
}
