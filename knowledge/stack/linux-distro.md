# Building and repackaging Linux distributions

## Where to run Linux commands on Windows
- WSL: check with `wsl -l -v`. Installing a distribution needs the owner's OK: `wsl --install -d Debian` (about 0.5 GB); the owner creates the Linux user and password. Then Code Duck runs commands with `run_command` shell `wsl`. Building images needs root inside WSL (`sudo`, which always asks the owner).
- Docker (Docker Desktop must be running): `docker run --rm --privileged -v "${PWD}:/work" -w /work debian:stable bash -lc "..."`. `--privileged` is needed for loop devices and chroots.
- Git Bash (shell `bash`) only gives Linux-style tools on Windows files; it cannot build distributions.
- Keep builds inside the Linux filesystem (`~/build` in WSL), not on `/mnt/f/...`: Windows drives are slow and lose Linux permissions and symlinks.
- NEVER run `dd`, `mkfs`, `fdisk`, `parted`, `wipefs` against real disks. Write images to files; the owner flashes USB sticks with a tool like Rufus or balenaEtcher.

## Debian / Ubuntu based
- **live-build** (official Debian live images):
  ```
  sudo apt install live-build
  mkdir mylive && cd mylive
  lb config --distribution bookworm --archive-areas "main contrib non-free-firmware" --debian-installer live
  echo "task-xfce-desktop firefox-esr" > config/package-lists/desktop.list.chroot
  mkdir -p config/includes.chroot/etc/skel && cp -r ~/dotfiles/. config/includes.chroot/etc/skel/
  sudo lb build    # -> live-image-amd64.hybrid.iso
  ```
  Hooks: `config/hooks/normal/9000-custom.hook.chroot` (shell script run inside the image). Clean: `sudo lb clean --purge`.
- **debootstrap** (minimal root filesystem): `sudo debootstrap bookworm ./rootfs http://deb.debian.org/debian`, then `sudo chroot ./rootfs` (mount /proc /sys /dev first).
- **mkosi** (systemd's image builder; Debian, Fedora, Arch, Ubuntu): `mkosi.conf` with `[Distribution] Distribution=debian Release=bookworm`, `[Content] Packages=...`, then `mkosi build`.
- Ubuntu remixes: Cubic (GUI) or manual remaster below.

## Remastering an existing ISO
```
mkdir iso squash && sudo mount -o loop distro.iso /mnt
cp -a /mnt/. iso/ && sudo umount /mnt
sudo unsquashfs -d squash iso/casper/filesystem.squashfs   # live/filesystem.squashfs on Debian
sudo mount --bind /dev squash/dev; sudo mount -t proc proc squash/proc; sudo mount -t sysfs sys squash/sys
sudo cp /etc/resolv.conf squash/etc/ && sudo chroot squash apt update && sudo chroot squash apt install -y <packages>
sudo umount squash/proc squash/sys squash/dev
sudo mksquashfs squash iso/casper/filesystem.squashfs -noappend -comp xz
# update iso/casper/filesystem.size and md5sum.txt, then rebuild a hybrid BIOS+UEFI ISO with xorriso,
# copying the boot options from: xorriso -indev distro.iso -report_el_torito as_mkisofs
```

## Arch based
- **archiso**: `cp -r /usr/share/archiso/configs/releng myiso`, edit `packages.x86_64`, `airootfs/` (files copied in), `profiledef.sh`, then `sudo mkarchiso -v -w /tmp/work -o out myiso`.

## Fedora / RHEL based
- Kiwi or `lorax`/`livemedia-creator` with a kickstart file; mkosi also works.

## Packaging software
- **.deb**: folder `pkg/DEBIAN/control` (Package, Version, Architecture, Maintainer, Depends, Description) + files under `pkg/usr/...`; build `dpkg-deb --build --root-owner-group pkg mytool_1.0_amd64.deb`; check with `lintian`. Proper source packages use `debhelper` (`debian/rules`, `dh_make`).
- **.rpm**: `rpmbuild -ba mytool.spec` with a spec file (Name, Version, Release, Summary, License, %install, %files).
- **Repackaging** an existing .deb: `dpkg-deb -R in.deb dir`, edit, `dpkg-deb -b dir out.deb`. RPM: `rpm2cpio x.rpm | cpio -idmv`.
- Universal formats: AppImage (`appimagetool`), Flatpak (`flatpak-builder` + manifest), Snap (`snapcraft`).
- Own APT repository: `reprepro` or a simple `dpkg-scanpackages . /dev/null | gzip > Packages.gz` served over HTTPS; sign with GPG.

## Testing images
- QEMU: `qemu-system-x86_64 -m 4096 -enable-kvm -cdrom out.iso -boot d` (KVM needs nested virtualisation in WSL; without it drop `-enable-kvm`, slower). UEFI: add `-bios /usr/share/ovmf/OVMF.fd`.
- On Windows, VirtualBox or Hyper-V can boot the ISO; screenshot the VM window and ask the vision model whether the desktop or installer appeared.

## Licences
Distributions are collections of free software: keep each package's licence, ship source for GPL parts (or a written offer), and remove trademarks (logos, names) when rebranding (Debian/Ubuntu/Fedora have trademark policies).
