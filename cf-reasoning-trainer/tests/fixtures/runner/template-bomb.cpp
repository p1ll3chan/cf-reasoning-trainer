template <class T> struct Grow { using type = typename Grow<Grow<T>>::type; };
int main() { Grow<int>::type x; (void)x; }
