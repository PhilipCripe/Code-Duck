# C++ (C++20) guide

## Style that avoids bugs
- Prefer value types, `std::unique_ptr` for ownership, references or raw pointers only for non-owning access. Avoid `new`/`delete` by hand.
- RAII for every resource (files, locks, handles). `std::scoped_lock` for mutexes.
- Use `const` and `constexpr` by default; `[[nodiscard]]` on functions whose result must be checked.
- `std::span`, `std::string_view` for non-owning views. Never keep a `string_view` to a temporary.
- Prefer `enum class`. Prefer `std::optional` / `std::expected` (C++23) over sentinel values.
- Range-for and `<algorithm>` (`std::ranges::sort`, `find_if`) instead of index loops when clearer.
- Integer types: `int32_t`/`int64_t` for saved data (stable sizes across platforms); watch signed/unsigned comparisons.
- Deterministic simulation (games): avoid `float` drift across machines for authoritative state where possible, seed RNGs explicitly (`std::mt19937_64` with a stored seed), never iterate `unordered_map` for gameplay order (order is unspecified).

## Common mistakes
- Dangling references from returning references to locals or to elements of a vector that later reallocates (`push_back` invalidates pointers/iterators).
- Iterator invalidation while erasing in a loop: use `std::erase_if(container, pred)` (C++20).
- Missing virtual destructor in a base class used polymorphically.
- Static initialisation order across translation units: use function-local statics.
- `std::move` on a `const` object silently copies.
- Undefined behaviour from signed overflow, out-of-bounds `operator[]` (use `.at()` in debug or assertions).

## Build: CMake
```cmake
cmake_minimum_required(VERSION 3.24)
project(sim LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_library(sim STATIC src/world.cpp src/needs.cpp)
target_include_directories(sim PUBLIC include)
if(MSVC)
  target_compile_options(sim PRIVATE /W4 /permissive- /utf-8)
else()
  target_compile_options(sim PRIVATE -Wall -Wextra -Wpedantic)
endif()
enable_testing()
add_executable(sim_tests tests/test_main.cpp)
target_link_libraries(sim_tests PRIVATE sim)
add_test(NAME sim_tests COMMAND sim_tests)
```
Configure and build on Windows (Visual Studio generator, multi-config):
`cmake -S . -B build` then `cmake --build build --config Debug` then `ctest --test-dir build -C Debug --output-on-failure`.

## Testing without frameworks
A tiny test main that returns non-zero on failure works with ctest:
```cpp
#include <cstdio>
static int failures = 0;
#define CHECK(x) do { if (!(x)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); ++failures; } } while (0)
int main() { CHECK(1 + 1 == 2); return failures ? 1 : 0; }
```
Larger projects: Catch2 (BSL-1.0) or GoogleTest (BSD-3) both allow commercial use.

## MSVC notes
- `/utf-8` avoids codepage warnings. `/permissive-` enforces standard conformance.
- Error LNK2019 = declared but not defined or library not linked. LNK2005 = defined twice (often a non-inline function in a header).
- C4996 warnings about "unsafe" CRT functions: use the standard alternatives rather than disabling.
