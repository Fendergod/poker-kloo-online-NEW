# Poker KLOO Rust — исходный проект

Этот архив содержит исходный проект отдельной Rust-версии Poker KLOO, собранной из ветки `rust-standalone`.

## Что находится в архиве

- `rust-standalone/` — исходный код приложения, `Cargo.toml`, `build.rs` и `Cargo.lock`.
- `offline/` и `online/` — игровые HTML/CSS/JS-файлы, которые приложение встраивает в EXE.
- `dice.ico`, `icon-512.png`, `manifest.json`, `pisa.mp3`, `super.png` — ресурсы, которые приложение использует и встраивает в EXE.
- `BUILD-RU.md` — эта инструкция.

Архив не содержит готовый EXE и не включает Microsoft WebView2 Runtime.

## Что понадобится для сборки

На Windows 10/11 x64:
1. Rust stable для MSVC (установить через rustup).
2. Visual Studio Build Tools с компонентом **Desktop development with C++** (MSVC и Windows SDK).
3. Microsoft Edge WebView2 Runtime.

## Повторная сборка

1. Распакуйте весь архив в обычную папку. Не перемещайте отдельно папки `offline`, `online` или `rust-standalone`.
2. Откройте PowerShell в распакованной папке.
3. Выполните:

```powershell
cargo build --manifest-path rust-standalone/Cargo.toml --release
```

Готовый файл появится здесь:

```
rust-standalone/target/release/poker-kloo-rust.exe
```

При первой сборке Cargo скачает необходимые Rust-зависимости, поэтому потребуется интернет. `Cargo.lock` фиксирует версии зависимостей для последующих сборок.

## Важные особенности

- Это отдельное приложение. Оно не заменяет Electron EXE и не меняет опубликованную веб-версию.
- Игровые ресурсы включаются в EXE на этапе компиляции; поэтому для сборки нужны исходные папки и файлы из этого архива.
- Для запуска готового EXE нужен установленный WebView2 Runtime. Сам Runtime в этот исходный архив не включён.
- Данные Rust-версии хранятся отдельно от данных Electron-версии.

## Исходная версия

Репозиторий: https://github.com/Fendergod/poker-kloo-online-NEW

Ветка: `rust-standalone`

Коммит исходников: `994dd6ccc426c038dc7447819ad244cddf3b38b4`
