# Televize: upravy pro beh ISO ve virtualnim pocitaci. ISO zustava beze zmeny,
# upraveny startovaci skript se jen za behu polozi pres puvodni.
f=system/etc/init.sh
n=/tmp/televize-init.sh
cat > $n <<'EOS'
# Virtualni grafika neumi video v YUV: prvni takovy snimek natrvalo zasekne obraz.
# FFmpeg umi RGB, ostatni dekodery videa proto vypneme.
televize_video()
{
	setprop persist.ffmpeg-codec2.pixel_format RGBX_8888
	x=/apex/com.android.media.swcodec/etc/media_codecs.xml
	[ -f $x ] || return
	grep -q 'televize' $x && return
	mkdir -p /dev/televize
	# video nejvys 1080p30 nebo 720p60: 4K zahlti pamet a 1080p60 procesor nestiha (asi 29 sn./s),
	# YouTube by pak kvuli zpozdeni zahodil uplne vsechny snimky a obraz by stal
	v=/vendor/etc/media_codecs.xml
	sed -e 's/max="3840x2160"/max="1920x1088"/; s/max="1958400"/max="245760"/' \
	    -e 's/^\(.*\)performance-point-3840x2160" value="30"\(.*\)$/\1performance-point-1920x1080" value="30"\2\n\1performance-point-1280x720" value="60"\2/' $v > /dev/televize/ffmpeg_codecs.xml
	chmod 644 /dev/televize/ffmpeg_codecs.xml
	mount --bind /dev/televize/ffmpeg_codecs.xml $v
	sed -e 's/\(<MediaCodec name="c2\.android\.[^"]*\.decoder" type="video[^"]*"\) enabled="[a-z]*"/\1/' \
	    -e 's/\(<MediaCodec name="c2\.android\.[^"]*\.decoder" type="video[^"]*"\)/\1 enabled="false"/' $x > /dev/televize/media_codecs.xml
	echo '<!-- televize -->' >> /dev/televize/media_codecs.xml
	chmod 755 /dev/televize; chmod 644 /dev/televize/media_codecs.xml
	mount --bind /dev/televize/media_codecs.xml $x
	setprop ctl.restart media
}
# Zvukovy ovladac drzi jen 21 ms zvuku, coz virtualni zvukovka neustoji: zvuk vypadava
# a YouTube, ktery podle nej ridi obraz, zahazuje snimky. Zvetsime mu zasobu na 340 ms.
televize_audio()
{
	setprop af.thread.throttle false # zasobu nechat naplnit az po okraj
	mkdir -p /dev/televize; chmod 755 /dev/televize
	for b in lib lib64; do
		a=/vendor/$b/hw/audio.primary.x86.so; o=/dev/televize/audio-$b.so
		[ -f $a ] || continue
		xxd -p $a | tr -d '\n' | sed 's/0200000080bb000000020000080000000000000000040000/0200000080bb000000080000080000000000000000100000/' | xxd -r -p > $o
		chmod 644 $o; chcon u:object_r:vendor_file:s0 $o 2>/dev/null
		[ "$(stat -c %s $o)" = "$(stat -c %s $a)" ] && mount --bind $o $a
	done
}
# Pred zapisem kazdeho snimku videa si ovladac zbytecne stahuje z grafiky jeho stary obsah
# (12 ms na snimek, video pak jede 7 sn./s misto 60). Dekoder (uid 1046) snimek vzdy prepise
# cely, tak mu ovladac mapuje jen pro zapis: gbm_bo_map dostane WRITE|DISCARD misto READ|WRITE
# a Mesa ten priznak propusti. Meni se jen presne ocekavane bajty, jinak se nedeje nic.
televize_bajty() # soubor posun ocekavane nove (hex)
{
	[ "$(dd if=$1 bs=1 skip=$2 count=$((${#3}/2)) 2>/dev/null | xxd -p | tr -d '\n')" = "$3" ] || return 1
	[ -z "$4" ] || echo $4 | xxd -r -p | dd of=$1 bs=1 seek=$2 conv=notrunc 2>/dev/null
}
televize_gpu()
{
	g=/vendor/lib64/libgallium_dri.so; w=/vendor/lib64/libgbm_mesa_wrapper.so
	grep -q " /[a-z/]*$w " /proc/mounts && return
	televize_bajty $g 17431913 83e103 && televize_bajty $w 18176 41b903000000 &&
		televize_bajty $w 18544 0000000000000000000000000000000000000000000000000000000000000000000000 || return
	d=/dev/televize; [ -d /data/local ] && d=/data/local/televize
	mkdir -p $d /dev/televize; chmod 755 $d
	if ! televize_bajty $d/gallium.so 17431913 83e10b || [ "$(stat -c %s $d/gallium.so)" != "$(stat -c %s $g)" ]; then
		cp $g $d/gallium.tmp && televize_bajty $d/gallium.tmp 17431913 83e103 83e10b && sync && mv $d/gallium.tmp $d/gallium.so || return
	fi
	cp $w /dev/televize/gbm.so
	televize_bajty /dev/televize/gbm.so 18544 00 50514153b8660000000f0541b9030000003d16040000750641b90a000000415b5958c3
	televize_bajty /dev/televize/gbm.so 18176 41b903000000 e86b01000090
	chmod 644 $d/gallium.so /dev/televize/gbm.so
	chcon u:object_r:same_process_hal_file:s0 $d/gallium.so /dev/televize/gbm.so 2>/dev/null
	mount --bind $d/gallium.so $g && mount --bind /dev/televize/gbm.so $w
}
televize_early()
{
	# komprimovana pamet misto odkladani na disk
	modprobe zram 2>/dev/null
	if [ -e /sys/block/zram0/disksize ]; then
		kb=$(sed -n 's/^MemTotal: *\([0-9]*\).*/\1/p' /proc/meminfo)
		echo lz4 > /sys/block/zram0/comp_algorithm 2>/dev/null
		echo "${kb}K" > /sys/block/zram0/disksize
		z=/dev/block/zram0; [ -e $z ] || z=/dev/zram0
		mkswap $z && swapon $z
		echo 100 > /proc/sys/vm/swappiness
		echo 0 > /proc/sys/vm/page-cluster
	fi
	[ "$LOWRAM" = 1 ] && set_property ro.config.low_ram true
	televize_video
	televize_audio
	televize_gpu
}
televize_ready()
{
	televize_video
	settings put global stay_on_while_plugged_in 7
	settings put system screen_off_timeout 2147483647
	stty -F /dev/ttyS0 raw -echo 2>/dev/null
	echo TELEVIZE-READY > /dev/ttyS0
	# Televize umi pres seriovy port jen tyhle dva prikazy. Nesmi bezet na pozadi:
	# init po skonceni sluzby ukonci i vsechno, co spustila.
	while read -r c; do
		case "$c" in
			*pause) input keyevent 127 ;;
			*poweroff) sync; reboot -p ;;
		esac
	done < /dev/ttyS0
}
EOS
# 1) grafika virtio  2) mount.sh odpojuje /data, ksu.sh instaluje root - vynechat  3) uspora pameti, hlaseni o startu
sed -e 's/i915|xe|nouveau)/i915|xe|nouveau|virtio*)/' \
    -e 's#/vendor/brtdtv/mount.sh#/vendor/brtdtv/vynechano#; s#/vendor/brtdtv/ksu.sh#/vendor/brtdtv/vynechano#' \
    -e 's/^\tinit_hal_gralloc$/\ttelevize_early\n\tinit_hal_gralloc/' \
    -e 's/^\tpost_bootcomplete$/\tpost_bootcomplete\n\ttelevize_ready/' $f >> $n
chmod 755 $n
mount --bind $n $f
