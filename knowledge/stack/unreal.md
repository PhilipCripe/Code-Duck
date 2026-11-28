# Unreal Engine 5.8 guide

## Project layout
- `<Name>.uproject`, `Source/<Module>/` (C++), `Content/` (assets, .uasset binary: never edit as text), `Config/` (Default*.ini), `Plugins/`.
- Never edit `Intermediate/`, `Binaries/`, `Saved/`, `DerivedDataCache/` by hand; they are generated.
- Module: `<Module>.Build.cs` lists dependencies (`PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "InputCore", "EnhancedInput" });`). Missing a module here gives linker errors (LNK2019) for that module's symbols.

## Reflection macros (UHT)
```cpp
#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "MyActor.generated.h"   // must be the LAST include

UCLASS()
class MYGAME_API AMyActor : public AActor
{
    GENERATED_BODY()
public:
    AMyActor();
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Survival")
    float Hunger = 0.f;
    UFUNCTION(BlueprintCallable, Category = "Survival")
    void Eat(float Amount);
protected:
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
};
```
- `MYGAME_API` = the module's export macro (module name uppercased + `_API`).
- Any `UObject*` member that must stay alive needs `UPROPERTY()` (or `TObjectPtr<>` with UPROPERTY), otherwise garbage collection frees it.
- Prefixes: A = Actor, U = UObject/component, F = plain struct, E = enum, I = interface, T = template. `USTRUCT(BlueprintType)` with `GENERATED_BODY()` for reflected structs.
- Create components in the constructor: `Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Mesh")); RootComponent = Mesh;`
- Spawn at runtime: `GetWorld()->SpawnActor<AMyActor>(Class, Location, Rotation);`
- Logging: `UE_LOG(LogTemp, Warning, TEXT("Hunger %f"), Hunger);` Define your own: `DECLARE_LOG_CATEGORY_EXTERN` / `DEFINE_LOG_CATEGORY`.
- Strings: `FString` (general), `FName` (identifiers, fast compare), `FText` (shown to players, localisable). Always wrap literals in `TEXT("...")`.
- Containers: `TArray`, `TMap`, `TSet`. `TArray::RemoveAll`, `FindByPredicate`.
- Timers: `GetWorldTimerManager().SetTimer(Handle, this, &AMyActor::Fn, 1.0f, true);`
- Delegates: `DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnDied, AActor*, Who);` + `UPROPERTY(BlueprintAssignable) FOnDied OnDied;`

## Enhanced Input (default in UE5)
Input Actions (`UInputAction`) + Mapping Context (`UInputMappingContext`) added through `UEnhancedInputLocalPlayerSubsystem` in `BeginPlay`; bind in `SetupPlayerInputComponent` via `Cast<UEnhancedInputComponent>(PlayerInputComponent)->BindAction(...)`.

## Building from the command line
- Typical errors: "generated.h must be last include"; "Unable to find module" (Build.cs or .uproject Modules list); "Expected an include at the top of the header"; Live Coding active (close editor or press Ctrl+Alt+F11 in editor).

## Running editor Python
- `import unreal`; e.g. `unreal.EditorAssetLibrary.list_assets('/Game/')`, `unreal.EditorLevelLibrary.get_all_level_actors()`, `unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([...])`.

## Automation tests
```cpp
#include "Misc/AutomationTest.h"
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FHungerTest, "Project.Survival.Hunger", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FHungerTest::RunTest(const FString& Parameters)
{
    TestEqual(TEXT("starts at zero"), 0.f, 0.f);
    return true;
}
```
Run headless: `UnrealEditor-Cmd.exe "<uproject>" -ExecCmds="Automation RunTests Project.Survival;Quit" -unattended -nullrhi -nosplash -nosound -stdout` (Code Duck: `run_tests` kind `unreal`, filter `Project.Survival`). Note flag names may differ in 5.8 (EAutomationTestFlags_ApplicationContextMask etc.): check the engine header `Runtime/Core/Public/Misc/AutomationTest.h` if it does not compile.

## Visual checks
Code Duck `screenshot` with `window: "UnrealEditor"` and a question. Or in-editor console `HighResShot 1920x1080` (saved under `Saved/Screenshots/`).

## Performance and rendering notes
- Nanite for dense static meshes; foliage Nanite needs `r.Nanite.Foliage=1`. Lumen for GI. Virtual Shadow Maps.
- `stat unit`, `stat gpu`, `ProfileGPU` console commands; Unreal Insights for CPU traces.

## Assets
- Fab items come in through the in-editor Fab window (owner signs in). Record licence and the "Allows usage with AI" flag in `assets/registry.json`.
