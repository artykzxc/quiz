
# 05 — Post Installation

> Arch Linux · Hyprland · Caelestia Shell
>
> Base System Configuration & Infrastructure
>
> Target device: Lenovo V15 G2 ITL

[← Arch Linux Installation](04-archinstall.md) |
[Main README](../README.md) |
[Next: Intel Drivers →](06-intel-drivers.md)

---

## 1. Introduction

Данный раздел описывает настройку базовой системы
после успешной установки Arch Linux.

Основная задача — подготовить стабильную,
безопасную и удобную системную инфраструктуру
для последующей установки Hyprland и Caelestia Shell.

На данном этапе графическое окружение
ещё не требуется.

### Main objectives

- Проверка установленной системы.
- Настройка пакетного менеджера.
- Настройка системных служб.
- Проверка загрузчика.
- Настройка пользователей.
- Настройка локализации.
- Настройка системного времени.
- Установка базовых инструментов.
- Настройка Fish Shell.
- Подготовка AUR и Paru.
- Настройка базовой безопасности.
- Подготовка графической инфраструктуры.
- Проверка стабильности системы.

> [!IMPORTANT]
> Все команды данной главы предназначены
> для новой установки Arch Linux.
>
> Не применяйте их автоматически
> к существующей системе CachyOS.

---

## 2. Target System Architecture

```text
Arch Linux
│
├── System Infrastructure
│   ├── systemd
│   ├── systemd-boot
│   ├── linux
│   ├── linux-lts
│   └── intel-ucode
│
├── Package Management
│   ├── Pacman
│   ├── Official repositories
│   ├── Reflector
│   ├── AUR
│   └── Paru
│
├── Networking
│   ├── NetworkManager
│   └── systemd-timesyncd
│
├── User Environment
│   ├── Bash
│   ├── Fish
│   ├── Git
│   ├── Fastfetch
│   └── CLI utilities
│
├── Storage
│   ├── ext4
│   ├── NVMe
│   ├── ZRAM
│   └── Periodic TRIM
│
└── Future Desktop
    ├── Wayland
    ├── Hyprland
    ├── Quickshell
    └── Caelestia Shell
```

---

## 3. First Login

После загрузки минимальной системы
ожидается текстовая консоль TTY.

Входим под обычным пользователем,
созданным во время установки.

Проверяем пользователя:

```bash
whoami
id
```

Проверяем административные права:

```bash
sudo -v
sudo -l
```

Повседневную работу необходимо выполнять
под обычным пользователем.

Root используется только для выполнения
административных операций.

---

## 4. System Identification

### Distribution

```bash
cat /etc/os-release
```

### Kernel

```bash
uname -r
uname -m
```

### Hostname

```bash
hostnamectl
```

### System information

```bash
lscpu
free -h
lsblk
```

Ожидаемая архитектура:

| Parameter | Expected |
| :--- | :--- |
| Distribution | Arch Linux |
| Architecture | x86_64 |
| CPU | Intel Core i3-1115G4 |
| RAM | Approximately 7.5 GiB |
| Boot mode | UEFI |
| Filesystem | ext4 |

Фактические результаты необходимо проверить.

---

## 5. Network Verification

### NetworkManager

```bash
systemctl status NetworkManager
```

```bash
nmcli device status
```

Если служба установлена, но не включена:

```bash
sudo systemctl enable --now NetworkManager
```

### Wi-Fi

```bash
nmcli radio wifi on
nmcli device wifi list
```

Подключение к сети:

```bash
nmcli --ask device wifi connect "YOUR_WIFI_NAME"
```

### Connectivity

```bash
ip route
getent hosts archlinux.org
curl -I https://archlinux.org
```

Дополнительная проверка:

```bash
ping -c 4 archlinux.org
```

Отсутствие ответа ICMP не всегда означает
отсутствие интернет-соединения.

---

## 6. Full System Update

Перед установкой дополнительных пакетов
необходимо обновить систему.

```bash
sudo pacman -Syu
```

Arch Linux использует rolling release.

Частичные обновления не поддерживаются.

> [!WARNING]
> Не используйте pacman -Sy с последующей
> установкой отдельных пакетов без полного
> обновления системы.

Если обновилось ядро, рекомендуется
перезагрузить компьютер после успешного
завершения обновления.

Перед крупными обновлениями необходимо
проверять официальные новости Arch Linux:

https://archlinux.org/news/

---

## 7. Pacman Configuration

Основной конфигурационный файл:

```text
/etc/pacman.conf
```

Перед изменением создаём резервную копию:

```bash
sudo cp -an /etc/pacman.conf /etc/pacman.conf.backup
```

Открываем конфигурацию:

```bash
sudo nano /etc/pacman.conf
```

В существующем разделе [options]
можно включить следующие параметры:

```ini
Color
CheckSpace
VerbosePkgLists
ParallelDownloads = 5
```

Не создавайте повторяющиеся параметры.

### Configuration overview

| Option | Purpose |
| :--- | :--- |
| Color | Colored terminal output |
| CheckSpace | Available disk space verification |
| VerbosePkgLists | Detailed package information |
| ParallelDownloads | Concurrent package downloads |

Количество параллельных загрузок
можно уменьшить при нестабильном интернете.

Не изменяйте параметры проверки
криптографических подписей пакетов.

### Verification

```bash
pacman-conf
```

---

## 8. Official Repositories

Основные репозитории Arch Linux:

| Repository | Purpose |
| :--- | :--- |
| core | Essential system components |
| extra | Applications and libraries |
| multilib | Optional 32-bit software |

### Recommended configuration

- core: enabled.
- extra: enabled.
- multilib: optional.
- testing repositories: disabled.
- Third-party repositories: disabled.

Для первоначальной настройки
multilib не является обязательным.

При необходимости его можно включить
в существующем файле pacman.conf:

```ini
[multilib]
Include = /etc/pacman.d/mirrorlist
```

После изменения репозиториев:

```bash
sudo pacman -Syu
```

Не подключайте репозитории CachyOS
к чистому Arch Linux без отдельного
анализа совместимости.

---

## 9. Mirror Optimization

Для управления списком зеркал
можно использовать Reflector.

### Installation

```bash
sudo pacman -S --needed reflector
```

### Backup

```bash
sudo cp -an /etc/pacman.d/mirrorlist \
    /etc/pacman.d/mirrorlist.backup
```

### Preview mirrors

```bash
reflector --latest 20 \
    --protocol https \
    --sort rate
```

### Generate mirror list

После проверки результатов:

```bash
sudo reflector \
    --latest 20 \
    --protocol https \
    --sort rate \
    --save /etc/pacman.d/mirrorlist
```

### Verify

```bash
cat /etc/pacman.d/mirrorlist
```

```bash
sudo pacman -Syu
```

### Optional automation

Конфигурационный файл:

```text
/etc/xdg/reflector/reflector.conf
```

Перед включением автоматического обновления
необходимо проверить его параметры.

```bash
sudo systemctl enable --now reflector.timer
```

```bash
systemctl status reflector.timer
```

Reflector не является обязательным,
если текущие зеркала работают стабильно.

---

## 10. Package Cache Management

Pacman сохраняет загруженные пакеты:

```text
/var/cache/pacman/pkg/
```

Кэш может использоваться
для восстановления отдельных пакетов.

### Check cache size

```bash
du -sh /var/cache/pacman/pkg/
```

### Install maintenance utilities

```bash
sudo pacman -S --needed pacman-contrib
```

### Preview cache cleanup

```bash
paccache -d -k 3
```

### Keep three package versions

```bash
sudo paccache -r -k 3
```

### Optional automatic cleanup

```bash
sudo systemctl enable --now paccache.timer
```

### Verification

```bash
systemctl status paccache.timer
```

Не рекомендуется регулярно очищать
весь кэш через pacman -Scc.

Сохранённые версии пакетов могут быть
полезны при диагностике регрессий.

---

## 11. Essential System Packages

### Development and administration

```bash
sudo pacman -S --needed \
    base-devel \
    git \
    sudo \
    nano \
    vim \
    curl \
    wget \
    rsync \
    tree
```

### Archive utilities

```bash
sudo pacman -S --needed \
    zip \
    unzip \
    tar \
    gzip \
    bzip2 \
    xz \
    zstd \
    libarchive
```

### Documentation

```bash
sudo pacman -S --needed \
    man-db \
    man-pages \
    texinfo
```

### Hardware diagnostics

```bash
sudo pacman -S --needed \
    pciutils \
    usbutils \
    smartmontools \
    nvme-cli \
    lm_sensors
```

### Network utilities

```bash
sudo pacman -S --needed \
    networkmanager \
    iproute2 \
    iputils \
    bind \
    iw \
    wireless-regdb
```

### System monitoring

```bash
sudo pacman -S --needed \
    fastfetch \
    btop \
    htop
```

Некоторые пакеты уже могут быть
установлены через Archinstall.

Параметр --needed предотвращает
ненужную переустановку актуальных пакетов.

---

## 12. Kernel Verification

Целевая конфигурация предусматривает
два ядра Linux.

| Package | Role |
| :--- | :--- |
| linux | Primary kernel |
| linux-lts | Alternative kernel |
| intel-ucode | Intel CPU microcode |
| linux-firmware | Hardware firmware |

### Check installed packages

```bash
pacman -Q linux linux-lts intel-ucode linux-firmware
```

### Check running kernel

```bash
uname -r
```

### Kernel headers

При необходимости:

```bash
sudo pacman -S --needed \
    linux-headers \
    linux-lts-headers
```

Заголовки ядра нужны для отдельных
задач разработки и внешних модулей.

Для штатных драйверов Intel
они обычно не обязательны.

---

## 13. Bootloader Verification

### systemd-boot status

```bash
sudo bootctl status
```

### Available boot entries

```bash
sudo bootctl list
```

### EFI filesystem

```bash
findmnt /boot
```

### Boot files

```bash
ls -lah /boot
```

Для выбранной классической схемы
ожидаются записи основного и LTS-ядер.

Пример структуры:

```text
/boot/
├── EFI/
├── loader/
│   ├── loader.conf
│   └── entries/
├── vmlinuz-linux
├── initramfs-linux.img
├── vmlinuz-linux-lts
└── initramfs-linux-lts.img
```

Фактическая структура зависит
от способа установки.

### Bootloader updates

Проверяем службу:

```bash
systemctl status systemd-boot-update.service
```

При необходимости обновление загрузчика
выполняется согласно документации systemd-boot.

Не запускайте bootctl install повторно
без подтверждённой необходимости.

---

## 14. Intel Microcode

Проверяем пакет:

```bash
pacman -Q intel-ucode
```

Проверяем сообщения ядра:

```bash
sudo journalctl -b -k | grep -i microcode
```

Текущая версия микрокода:

```bash
grep microcode /proc/cpuinfo
```

Микрокод должен обновляться
через официальные пакеты Arch Linux.

Не следует вручную изменять
конфигурацию ранней загрузки микрокода
без проверки используемого initramfs.

---

## 15. Hostname Configuration

Предлагаемое имя компьютера:

```text
arch-lenovo
```

Проверка:

```bash
hostnamectl
```

При необходимости изменить:

```bash
sudo hostnamectl set-hostname arch-lenovo
```

Проверяем:

```bash
cat /etc/hostname
```

### Hosts configuration

Проверяем существующий файл:

```bash
cat /etc/hosts
```

Пример базовой конфигурации:

```text
127.0.0.1 localhost
::1 localhost
127.0.1.1 arch-lenovo.localdomain arch-lenovo
```

Не удаляйте существующие записи,
если они необходимы приложениям.

---

## 16. Locale Configuration

Целевая конфигурация:

| Parameter | Value |
| :--- | :--- |
| System language | English |
| Primary locale | en_US.UTF-8 |
| Secondary locale | ru_RU.UTF-8 |
| Encoding | UTF-8 |

### Edit locale.gen

```bash
sudo nano /etc/locale.gen
```

Раскомментировать:

```text
en_US.UTF-8 UTF-8
ru_RU.UTF-8 UTF-8
```

### Generate locales

```bash
sudo locale-gen
```

### Set default locale

```bash
sudo localectl set-locale LANG=en_US.UTF-8
```

### Verification

```bash
locale
locale -a
localectl status
```

Для применения изменений
может потребоваться повторный вход.

Русская раскладка Hyprland
будет настроена отдельно.

---

## 17. Timezone and System Clock

Целевой часовой пояс:

```text
Asia/Bishkek
```

### Configure timezone

```bash
sudo timedatectl set-timezone Asia/Bishkek
```

### Enable synchronization

```bash
sudo timedatectl set-ntp true
```

### Verification

```bash
timedatectl status
```

### Hardware clock

Рекомендуется хранить аппаратное время
в формате UTC.

Проверяем:

```bash
timedatectl
```

При необходимости:

```bash
sudo timedatectl set-local-rtc 0
```

Не изменяйте режим аппаратных часов
без дополнительной проверки,
если используется dual boot.

---

## 18. User and Group Configuration

Проверяем текущего пользователя:

```bash
id
groups
```

Проверяем группу wheel:

```bash
getent group wheel
```

Проверяем sudo:

```bash
sudo -l
```

Если административные права уже работают,
дополнительная настройка не требуется.

### Sudo configuration

Для редактирования sudoers
используется исключительно visudo.

```bash
sudo EDITOR=nano visudo
```

Стандартное правило для группы wheel:

```text
%wheel ALL=(ALL:ALL) ALL
```

Проверяем синтаксис:

```bash
sudo visudo -c
```

### Security recommendations

- Не использовать root для обычной работы.
- Не отключать пароль sudo без необходимости.
- Не добавлять пользователя во все системные группы.
- Не изменять права системных файлов массово.
- Использовать минимально необходимые разрешения.

Доступ к устройствам Wayland обычно
управляется через systemd-logind и udev.

---

## 19. System Services

### Inspect enabled services

```bash
systemctl list-unit-files --state=enabled
```

### Inspect running services

```bash
systemctl list-units --type=service --state=running
```

### Recommended services

| Service | Purpose | Status |
| :--- | :--- | :--- |
| NetworkManager.service | Networking | Required |
| systemd-timesyncd.service | Time synchronization | Recommended |
| fstrim.timer | SSD maintenance | Recommended |
| paccache.timer | Package cache maintenance | Optional |
| reflector.timer | Mirror maintenance | Optional |
| bluetooth.service | Bluetooth | If required |
| power-profiles-daemon.service | Power profiles | Later |

Не включайте службы только потому,
что они присутствуют в данном списке.

Необходимость каждой службы
должна быть подтверждена.

---

## 20. SSD Maintenance

Целевой накопитель:

```text
Samsung NVMe SSD
Approximately 238.5 GiB
```

### Check storage

```bash
lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS
```

### Check discard support

```bash
lsblk --discard
```

### Enable periodic TRIM

При наличии поддержки TRIM:

```bash
sudo systemctl enable --now fstrim.timer
```

### Verify timer

```bash
systemctl status fstrim.timer
```

```bash
systemctl list-timers fstrim.timer
```

### NVMe health

```bash
sudo nvme list
```

```bash
sudo smartctl -a /dev/nvme0
```

Имя NVMe-контроллера необходимо
проверить перед выполнением команды.

Не публикуйте серийный номер SSD
из диагностических отчётов.

---

## 21. ZRAM Verification

Для системы с 8 ГБ RAM
предусматривается использование ZRAM.

### Check current configuration

```bash
free -h
swapon --show
zramctl
```

### Check generator package

```bash
pacman -Q zram-generator
```

### Inspect configuration

```bash
ls -la /etc/systemd/zram-generator.conf*
```

Если Archinstall уже настроил ZRAM,
не создавайте вторую конфигурацию.

### Example target configuration

```ini
[zram0]
zram-size = ram
compression-algorithm = zstd
swap-priority = 100
```

Данный пример является предварительным.

Окончательная конфигурация будет
рассмотрена в главе Optimization.

ZRAM не обеспечивает гибернацию
на выключенном устройстве.

---

## 22. Fish Shell Installation

Fish используется как основной
интерактивный пользовательский Shell.

### Installation

```bash
sudo pacman -S --needed fish
```

### Verify version

```bash
fish --version
```

### Launch Fish

```bash
fish
```

### Recommended architecture

Для первоначальной настройки
рекомендуется сохранить Bash
в качестве login shell.

Fish можно использовать
как интерактивную оболочку терминала.

Это позволяет сохранить совместимость
с POSIX-скриптами и системными инструментами.

### Optional default shell

Если пользователь предпочитает Fish
в качестве login shell:

```bash
command -v fish
cat /etc/shells
```

После проверки пути:

```bash
chsh -s /usr/bin/fish
```

Для применения требуется повторный вход.

### Restore Bash

```bash
chsh -s /bin/bash
```

### Important compatibility note

Fish не является POSIX-совместимой оболочкой.

Bash-скрипты необходимо запускать
через Bash или соответствующий shebang.

---

## 23. Fish Configuration

Основная директория:

```text
~/.config/fish/
```

### Create configuration directory

```bash
mkdir -p ~/.config/fish
```

### Configuration structure

```text
~/.config/fish/
├── config.fish
├── conf.d/
├── functions/
└── completions/
```

### Example config.fish

```fish
if status is-interactive
    set -g fish_greeting ""

    alias ll 'ls -lah'
    alias gs 'git status'
    alias gd 'git diff'
    alias gl 'git log --oneline -10'
    alias update 'sudo pacman -Syu'
end
```

### Validate configuration

```bash
fish -n ~/.config/fish/config.fish
```

### Reload

Внутри Fish:

```fish
source ~/.config/fish/config.fish
```

### Recommendations

- Не сохранять API-ключи в config.fish.
- Не запускать тяжёлые программы при каждом открытии терминала.
- Не создавать конфликтующие aliases.
- Проверять конфигурацию после изменений.

---

## 24. Modern CLI Utilities

Для повышения удобства работы
можно установить современные
инструменты командной строки.

```bash
sudo pacman -S --needed \
    eza \
    bat \
    fd \
    ripgrep \
    fzf \
    zoxide \
    jq \
    less
```

### Tool overview

| Tool | Purpose |
| :--- | :--- |
| eza | Modern file listing |
| bat | File viewing |
| fd | File search |
| ripgrep | Text search |
| fzf | Fuzzy search |
| zoxide | Directory navigation |
| jq | JSON processing |
| less | Text pagination |

### Examples

```bash
eza -lah
```

```bash
bat /etc/os-release
```

```bash
fd --extension md
```

```bash
rg "Hyprland" .
```

### Zoxide integration with Fish

Добавить в config.fish:

```fish
if status is-interactive
    zoxide init fish | source
end
```

После повторного запуска Fish:

```fish
z ~/Documents
```

---

## 25. Fastfetch

### Installation

```bash
sudo pacman -S --needed fastfetch
```

### Launch

```bash
fastfetch
```

### Generate configuration

Если пользовательская конфигурация
ещё отсутствует:

```bash
fastfetch --gen-config
```

Стандартное расположение:

```text
~/.config/fastfetch/config.jsonc
```

Детальное оформление Fastfetch
будет выполнено в главе Customization.

Не рекомендуется запускать Fastfetch
при каждом старте неинтерактивного Shell.

---

## 26. Git Configuration

### Installation

```bash
sudo pacman -S --needed git github-cli
```

### Verify

```bash
git --version
gh --version
```

### User identity

Замените значения собственными данными:

```bash
git config --global user.name "YOUR_NAME"
git config --global user.email "YOUR_EMAIL"
```

Для публичных коммитов можно использовать
GitHub noreply email.

### Default branch

```bash
git config --global init.defaultBranch main
```

### Default editor

```bash
git config --global core.editor nano
```

### Inspect configuration

```bash
git config --global --list
```

Не публикуйте необработанный вывод,
если конфигурация содержит личные данные.

### GitHub authentication

```bash
gh auth login
```

```bash
gh auth status
```

Не сохраняйте токены в публичных
репозиториях и документации.

---

## 27. Arch User Repository

AUR — пользовательский репозиторий
с описаниями сборки пакетов.

AUR не является официальным
бинарным репозиторием Arch Linux.

### Package management architecture

```text
Official repositories
        |
      Pacman

Arch User Repository
        |
     PKGBUILD
        |
     makepkg
        |
      Paru
```

### Security considerations

Перед установкой AUR-пакета
необходимо проверять:

- PKGBUILD.
- Источники загрузки.
- Install scripts.
- Зависимости.
- Контрольные суммы.
- Изменения между версиями.
- Репутацию и состояние пакета.

Популярность AUR-пакета
не гарантирует его безопасность.

---

## 28. Paru Installation

Paru используется для удобной работы
с AUR и официальными репозиториями.

### Required packages

```bash
sudo pacman -S --needed base-devel git
```

### Prepare build directory

```bash
mkdir -p ~/builds
cd ~/builds
```

### Clone AUR package

```bash
git clone https://aur.archlinux.org/paru.git
cd paru
```

### Review package build

```bash
less PKGBUILD
```

Проверяем дополнительные файлы:

```bash
ls -la
```

При необходимости изучаем
ссылки на исходный код и зависимости.

### Build and install

Только после проверки:

```bash
makepkg -si
```

> [!IMPORTANT]
> makepkg необходимо запускать
> под обычным пользователем.
>
> Не используйте sudo makepkg.

### Verification

```bash
paru --version
```

```bash
pacman -Q paru
```

Сборка Rust-приложения может занимать
значительное время на Intel Core i3
с двумя ядрами и 8 ГБ RAM.

Перед сборкой рекомендуется закрыть
ненужные тяжёлые приложения.

---

## 29. Paru Usage

### Search packages

```bash
paru -Ss PACKAGE_NAME
```

### Package information

```bash
paru -Si PACKAGE_NAME
```

### Install package

```bash
paru -S PACKAGE_NAME
```

### Full update

```bash
paru -Syu
```

### List foreign packages

```bash
pacman -Qm
```

### Review local configuration

```text
/etc/paru.conf
```

Пользовательская конфигурация
может зависеть от версии Paru.

Не отключайте просмотр изменений
PKGBUILD ради ускорения установки.

Не используйте автоматическое
подтверждение неизвестных AUR-пакетов.

---

## 30. AUR Build Performance

Целевая аппаратная платформа:

```text
Intel Core i3-1115G4
2 cores / 4 threads
8 GB RAM
```

При сборке больших пакетов
возможна высокая нагрузка
на процессор и оперативную память.

### Monitoring

```bash
btop
```

```bash
free -h
```

```bash
swapon --show
```

### Optional makepkg configuration

Файл:

```text
/etc/makepkg.conf
```

Параметр параллельной сборки
можно настраивать при необходимости.

Пример консервативного значения:

```bash
MAKEFLAGS="-j2"
```

Это влияет на инструменты сборки,
которые используют MAKEFLAGS.

Rust, Ninja и другие системы сборки
могут иметь отдельные параметры.

Не следует применять агрессивные
компиляторные оптимизации
без тестирования стабильности.

---

## 31. Basic Firewall

Для базовой защиты сетевых соединений
можно использовать UFW.

### Installation

```bash
sudo pacman -S --needed ufw
```

### Check existing configuration

```bash
sudo ufw status verbose
```

### Default policy

Для обычного ноутбука:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
```

### Enable firewall

При отсутствии конфликтующего
сетевого firewall:

```bash
sudo ufw enable
sudo systemctl enable --now ufw.service
```

### Verification

```bash
sudo ufw status verbose
```

> [!NOTE]
> Локальные серверы разработки,
> QR-приложения и сетевые тесты
> могут требовать отдельных правил.

Не открывайте все входящие порты
ради работы одного приложения.

Не применяйте данные правила
к удалённому серверу без проверки
доступа к SSH.

---

## 32. SSH Client and Server

### Installation

```bash
sudo pacman -S --needed openssh
```

SSH-клиент используется для:

- Git repositories.
- Remote development.
- Remote administration.

Для работы SSH-клиента
не требуется запускать sshd.service.

### Server status

```bash
systemctl is-enabled sshd.service
```

SSH-сервер следует включать
только при необходимости
и после настройки безопасности.

Не публикуйте приватные SSH-ключи.

---

## 33. Bluetooth Preparation

Наличие и работоспособность Bluetooth
на целевом ноутбуке ещё требуют проверки.

### Diagnostics

```bash
lsusb
rfkill list
```

### Optional packages

```bash
sudo pacman -S --needed bluez bluez-utils
```

### Enable Bluetooth

Только если Bluetooth необходим:

```bash
sudo systemctl enable --now bluetooth.service
```

### Verification

```bash
bluetoothctl list
```

Подробная настройка Bluetooth
будет выполнена в главе Audio and Network.

---

## 34. Fonts Preparation

Для графического окружения
необходимо предусмотреть базовые шрифты.

```bash
sudo pacman -S --needed \
    fontconfig \
    noto-fonts \
    noto-fonts-emoji \
    ttf-dejavu \
    ttf-liberation
```

### Optional monospace fonts

```bash
sudo pacman -S --needed \
    ttf-jetbrains-mono \
    ttf-jetbrains-mono-nerd
```

### Verify fonts

```bash
fc-list : family | sort -u
```

### Update user font cache

```bash
fc-cache -f
```

Дополнительные шрифты Caelestia
будут определены согласно
актуальным требованиям проекта.

---

## 35. Wayland Infrastructure Preparation

Графическое окружение будет
устанавливаться отдельным этапом.

Базовая инфраструктура может включать:

| Package | Purpose |
| :--- | :--- |
| wayland | Wayland libraries |
| wayland-protocols | Wayland protocols |
| xorg-xwayland | X11 application compatibility |
| xdg-user-dirs | User directories |
| xdg-utils | Desktop integration |
| qt6-wayland | Qt Wayland integration |

### Optional preparation

```bash
sudo pacman -S --needed \
    wayland \
    wayland-protocols \
    xorg-xwayland \
    xdg-user-dirs \
    xdg-utils \
    qt6-wayland
```

Графические драйверы Intel
рассматриваются в следующей главе.

Hyprland, Quickshell и Caelestia Shell
пока не устанавливаются.

---

## 36. User Directories

Создаём стандартные пользовательские
директории под обычным пользователем:

```bash
xdg-user-dirs-update
```

Ожидаемая структура:

```text
~/
├── Desktop/
├── Documents/
├── Downloads/
├── Music/
├── Pictures/
├── Public/
├── Templates/
└── Videos/
```

Проверяем:

```bash
ls -la ~
```

### Development directories

При необходимости:

```bash
mkdir -p ~/Projects
mkdir -p ~/builds
mkdir -p ~/Pictures/Wallpapers
```

Пользовательские проекты можно
организовать по собственному усмотрению.

---

## 37. Configuration Backups

Перед дальнейшими изменениями
рекомендуется сохранить базовые
системные конфигурации.

```bash
mkdir -p ~/system-backup
```

### Pacman configuration

```bash
cp -an /etc/pacman.conf ~/system-backup/
```

### Mirror list

```bash
cp -an /etc/pacman.d/mirrorlist ~/system-backup/
```

### Package inventory

```bash
pacman -Qqe > ~/system-backup/packages-explicit.txt
```

### Service inventory

```bash
systemctl list-unit-files --state=enabled \
    > ~/system-backup/services-enabled.txt
```

### Kernel information

```bash
uname -a > ~/system-backup/kernel.txt
```

Данная копия предназначена
для локальной диагностики.

Она не заменяет внешний backup.

---

## 38. System Health Verification

### Failed services

```bash
systemctl --failed
```

### User services

```bash
systemctl --user --failed
```

### Boot errors

```bash
sudo journalctl -b -p err
```

### Kernel warnings

```bash
sudo journalctl -b -k -p warning
```

### Boot performance

```bash
systemd-analyze
```

```bash
systemd-analyze critical-chain
```

```bash
systemd-analyze blame
```

Не отключайте системные службы
исключительно на основании
результата systemd-analyze blame.

Длительная инициализация службы
не всегда означает, что она
замедляет критический путь загрузки.

---

## 39. Storage and Memory Baseline

Перед установкой рабочего окружения
необходимо зафиксировать исходное
потребление ресурсов.

### Memory

```bash
free -h
```

### Swap

```bash
swapon --show
zramctl
```

### Storage

```bash
df -h
```

### Processes

```bash
ps -eo pid,comm,%cpu,%mem --sort=-%mem | head -n 15
```

### Monitoring

```bash
btop
```

### Baseline report

| Metric | Measured value |
| :--- | :--- |
| Idle RAM usage | Pending |
| Available RAM | Pending |
| Swap usage | Pending |
| Root filesystem usage | Pending |
| Boot time | Pending |
| CPU temperature | Pending |
| Failed services | Pending |

Результаты необходимо получить
на фактически установленной системе.

Не следует указывать вымышленные
показатели производительности.

---

## 40. System Temperature

### Install sensors

```bash
sudo pacman -S --needed lm_sensors
```

### Read temperatures

```bash
sensors
```

### CPU frequency information

```bash
lscpu
```

Дополнительная настройка управления
температурой и энергопотреблением
будет выполнена позднее.

Не изменяйте температурные ограничения
и защитные механизмы процессора.

---

## 41. Package Inventory

После завершения базовой настройки
сохраняем список пакетов.

### Explicit packages

```bash
pacman -Qqe
```

### Native packages

```bash
pacman -Qqen
```

### Foreign packages

```bash
pacman -Qqem
```

### Save inventory

```bash
pacman -Qqe > ~/system-backup/packages-explicit.txt
pacman -Qqen > ~/system-backup/packages-native.txt
pacman -Qqem > ~/system-backup/packages-foreign.txt
```

В будущем данные списки будут
использоваться для формирования
проверенного набора пакетов проекта.

---

## 42. Troubleshooting

### Problem A — Pacman database locked

Проверяем наличие активных процессов:

```bash
pgrep -a pacman
pgrep -a makepkg
pgrep -a paru
```

Не удаляйте файл блокировки,
пока выполняется пакетная операция.

Если блокировка осталась после сбоя,
необходимо убедиться, что пакетный
менеджер действительно завершён.

### Problem B — Package signature error

Проверяем:

```bash
timedatectl status
pacman -Q archlinux-keyring
```

Изучаем сообщения пакетного менеджера.

Не отключаем проверку подписей.

### Problem C — Slow downloads

Проверяем:

- Internet connection.
- DNS.
- Mirror synchronization.
- Mirror availability.
- ParallelDownloads.

### Problem D — Fish configuration error

Проверяем синтаксис:

```bash
fish -n ~/.config/fish/config.fish
```

При необходимости запускаем Bash:

```bash
bash
```

### Problem E — AUR build failure

Проверяем:

- PKGBUILD.
- Dependencies.
- Available RAM.
- Available storage.
- Compiler errors.
- Upstream issues.

Не используем случайные исправления
без понимания причины ошибки.

### Problem F — NetworkManager unavailable

```bash
systemctl status NetworkManager
```

```bash
sudo journalctl -b -u NetworkManager
```

### Problem G — Boot failure after update

Используем альтернативное ядро,
если оно доступно в systemd-boot.

При необходимости загружаемся
с официального Arch ISO.

Не форматируем накопитель
в попытке исправить ошибку загрузки.

---

## 43. Recommended Package Groups

### Core utilities

```text
base-devel
git
sudo
nano
vim
curl
wget
rsync
tree
```

### Shell and terminal utilities

```text
fish
fastfetch
btop
htop
eza
bat
fd
ripgrep
fzf
zoxide
jq
```

### Package management

```text
pacman-contrib
reflector
paru
```

### Hardware diagnostics

```text
pciutils
usbutils
smartmontools
nvme-cli
lm_sensors
```

### Network

```text
networkmanager
openssh
iputils
iproute2
iw
```

### Optional security

```text
ufw
```

### Desktop preparation

```text
wayland
wayland-protocols
xorg-xwayland
xdg-user-dirs
xdg-utils
qt6-wayland
```

Paru устанавливается через AUR,
а не через стандартный список
официальных пакетов.

Окончательные списки будут размещены:

```text
packages/
├── official.txt
└── aur.txt
```

---

## 44. System Acceptance Criteria

| Component | Requirement |
| :--- | :--- |
| User login | Operational |
| sudo | Operational |
| Pacman | Operational |
| System update | Completed |
| Official repositories | Operational |
| NetworkManager | Operational |
| DNS | Operational |
| HTTPS | Operational |
| Primary kernel | Operational |
| LTS kernel | Operational |
| Intel microcode | Installed |
| EFI partition | Mounted |
| SSD maintenance | Configured |
| Locale | Configured |
| Timezone | Configured |
| Fish | Operational |
| Git | Operational |
| Paru | Operational if installed |
| ZRAM | Verified |
| Critical services | Reviewed |

---

## 45. Final Checklist

### Base system

- [ ] Arch Linux verified.
- [ ] User login verified.
- [ ] Administrative permissions verified.
- [ ] Full system update completed.
- [ ] Primary kernel verified.
- [ ] LTS kernel verified.
- [ ] Intel microcode verified.

### Package management

- [ ] Pacman configured.
- [ ] Official repositories verified.
- [ ] Mirrors verified.
- [ ] Package cache policy configured.
- [ ] Base development packages installed.
- [ ] AUR security principles reviewed.
- [ ] Paru installed if required.

### User environment

- [ ] Hostname configured.
- [ ] Locale configured.
- [ ] Timezone configured.
- [ ] NTP operational.
- [ ] Fish installed.
- [ ] CLI utilities installed.
- [ ] Git configured.
- [ ] User directories created.

### Storage

- [ ] NVMe detected.
- [ ] Root filesystem verified.
- [ ] EFI filesystem verified.
- [ ] TRIM support checked.
- [ ] ZRAM configuration checked.

### Security

- [ ] Package signature verification enabled.
- [ ] User privileges reviewed.
- [ ] Firewall decision made.
- [ ] Unnecessary network services disabled.
- [ ] Credentials protected.

### Diagnostics

- [ ] Failed services reviewed.
- [ ] Boot errors reviewed.
- [ ] Memory baseline recorded.
- [ ] Storage baseline recorded.
- [ ] CPU temperature checked.
- [ ] Package inventory saved.

---

## 46. Next Stage

После завершения базовой настройки
переходим к установке и проверке
графических драйверов Intel.

[06 — Intel Drivers](06-intel-drivers.md)

```text
Arch Linux Base
       |
System Infrastructure
       |
Intel Graphics Drivers
       |
Mesa / Vulkan / VA-API
       |
Wayland
       |
Hyprland
       |
Quickshell
       |
Caelestia Shell
```

---

## 47. Official References

- [ArchWiki — General Recommendations](https://wiki.archlinux.org/title/General_recommendations)
- [ArchWiki — Pacman](https://wiki.archlinux.org/title/Pacman)
- [ArchWiki — System Maintenance](https://wiki.archlinux.org/title/System_maintenance)
- [ArchWiki — Reflector](https://wiki.archlinux.org/title/Reflector)
- [ArchWiki — Arch User Repository](https://wiki.archlinux.org/title/Arch_User_Repository)
- [ArchWiki — Makepkg](https://wiki.archlinux.org/title/Makepkg)
- [ArchWiki — Fish](https://wiki.archlinux.org/title/Fish)
- [ArchWiki — Sudo](https://wiki.archlinux.org/title/Sudo)
- [ArchWiki — NetworkManager](https://wiki.archlinux.org/title/NetworkManager)
- [ArchWiki — Solid State Drive](https://wiki.archlinux.org/title/Solid_state_drive)
- [ArchWiki — ZRAM](https://wiki.archlinux.org/title/Zram)
- [ArchWiki — Uncomplicated Firewall](https://wiki.archlinux.org/title/Uncomplicated_Firewall)
- [Paru GitHub](https://github.com/Morganamilo/paru)
- [Fish Documentation](https://fishshell.com/docs/current/)
- [Arch Linux Package Database](https://archlinux.org/packages/)
- [Arch Linux News](https://archlinux.org/news/)

---

<div align="center">

**ARCH LINUX × HYPRLAND × CAELESTIA**

Post Installation · Chapter 05

Stable Foundation. Clean Architecture. Maximum Control.

[← Arch Linux Installation](04-archinstall.md) |
[Main README](../README.md) |
[Next Chapter →](06-intel-drivers.md)

</div>
