"use client";

import { useState, useRef, useEffect } from "react";
import ReactCrop, { Crop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";

interface ImageCropperProps {
    imageSrc: string;
    open: boolean;
    /** 多页裁剪时显示「第 n / N 页」，单页不显示。 */
    pageLabel?: string;
    onClose: () => void;
    onCropComplete: (croppedImageBlob: Blob) => void;
}

/**
 * 拍照收错题的裁剪器。
 *
 * ★★★ 2026-11-12 用户报障：「错题拍照应该自动全屏操作，不然题目很小不好手动裁剪」。
 *   改之前是 `DialogContent className="max-w-3xl h-[90vh]"` + 图片
 *   `maxHeight: 70vh` / `maxWidth: 100%`。手机上（390×844）算一遍就知道为什么小：
 *   图最多 358 宽，竖拍的题（3:4 ~ 9:19）在 358 宽下高度早就超过 70vh=590 ⇒ 被压成
 *   约 273×590 —— 一道题在屏上不到 300px 宽，拖裁剪框时手指轻轻一碰就越过整道题。
 *   桌面端 90vh 的弹窗里还白白空着 20vh 不画图。
 *
 *   修法三条：
 *   ① Dialog **全屏**（w-screen / h-[100dvh] / 去内边距），图片区吃掉全部剩余高度；
 *   ② 图片不再按 70vh 封顶，改成「可用空间能给多大就给多大」（max-w/max-h 100%）；
 *   ③ 加 1×/2× 放大 —— 字还是小的时候能放大再看再裁。放大改的是**真实布局宽度**
 *      （`width: 200%`），不是 CSS `transform: scale()`：transform 会让
 *      `getBoundingClientRect()` 返回缩放后的框，ReactCrop 若据此算坐标会差一倍。
 *
 * ★★ 2026-12-05 用户报障：「错题本手机版拍照那里裁剪无法下滑，不好用」。
 *   根因：ReactCrop 的裁剪框/手柄带 `touch-action:none`，初始框又是 96% 几乎盖满整图，
 *   手机手指落在图上就一定落在框内 —— 滑动被组件吃掉用来拖框，外层滚动容器永远收不到
 *   手势，放大到 2× 后根本没法下滑看图片下半部分。另有一个隐藏问题：1× 时图片
 *   `maxHeight:100%` 的父层只有 `min-height`（min-h-full），百分比高度没有确定参照，
 *   长竖图会按原尺寸撑破容器，也被迫去滚动。
 *   修法：
 *   ① 1× 改成 flex column + `flex-1 min-h-0` 的**确定高度**图片区，整图一次适配可视区；
 *   ② 2× 时默认进入「移动图片」模式，给裁剪层加 `pointer-events:none`，让触摸穿透到
 *      滚动容器；点「调整选区」才恢复拖框，两种手势不再互相抢；
 *   ③ 加「全选」一键把框复位到 96%，免去缩小后想恢复全选时手动拉半天。
 *   ⚠️ `pointer-events:none` 不能省：光靠 overflow-auto 在手机上无效，触摸仍被裁剪框吞掉。
 *
 * ★★ 裁剪坐标一律由**百分比 crop** 现算，不依赖 `completedCrop`：
 *   放大后 `completedCrop` 还是上一次拖动时的**渲染像素**，直接拿去裁剪就会错位
 *   （同一块区域在 2× 下像素坐标翻倍）。百分比与渲染尺寸无关，放大/缩放都安全。
 *   ⚠️ 这条是"改为百分比"的真正理由 —— 若哪天把 zoom 去掉，也别退回用 completedCrop。
 *
 * ★ 初始裁剪框几乎贴住整幅图（96%）：学生多半只想裁掉桌面、手指、别的题目，
 *   原来默认 80%×50% 居中，反而每次都要先把框拉大。
 */
export function ImageCropper({ imageSrc, open, pageLabel, onClose, onCropComplete }: ImageCropperProps) {
    const { t } = useLanguage();
    const [crop, setCrop] = useState<Crop>();
    const [zoom, setZoom] = useState(1);
    /** 放大后默认平移：手指滑动用来滚图片；点「调整选区」才交还给 ReactCrop 拖框。 */
    const [panMode, setPanMode] = useState(false);
    const imgRef = useRef<HTMLImageElement>(null);

    // 每次打开/换图都回到 1×、可裁剪态 —— 上一张的放大/平移状态留到下一张，
    // 会让人以为图变小了、或者怎么拖都拖不动框。
    useEffect(() => {
        if (open) {
            setZoom(1);
            setPanMode(false);
        }
    }, [open, imageSrc]);

    function onImageLoad() {
        setCrop({ unit: "%", x: 2, y: 2, width: 96, height: 96 });
    }

    /** 切缩放：放大即进平移模式，保证手机上第一下滑动就是「下滑看下面」而不是拖框。 */
    function changeZoom(z: number) {
        setZoom(z);
        setPanMode(z > 1);
    }

    /** 一键恢复几乎全图的选区（缩过框后不必手动拉回四角）。 */
    function resetCrop() {
        setCrop({ unit: "%", x: 2, y: 2, width: 96, height: 96 });
    }

    /** 按百分比 crop 从原图裁一块，输出 JPEG Blob。 */
    const getCroppedImg = async (image: HTMLImageElement, c: Crop): Promise<Blob | null> => {
        const canvas = document.createElement("canvas");
        const nw = image.naturalWidth;
        const nh = image.naturalHeight;
        if (!nw || !nh) return null;

        const sx = (c.x / 100) * nw;
        const sy = (c.y / 100) * nh;
        const sw = Math.max(1, (c.width / 100) * nw);
        const sh = Math.max(1, (c.height / 100) * nh);

        canvas.width = Math.round(sw);
        canvas.height = Math.round(sh);
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;

        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

        return new Promise((resolve, reject) => {
            canvas.toBlob(
                (blob) => (blob ? resolve(blob) : reject(new Error("Canvas is empty"))),
                "image/jpeg",
                0.92,
            );
        });
    };

    const handleConfirm = async () => {
        const img = imgRef.current;
        if (!img) return;
        try {
            // 没拖过（crop 还是 undefined）就等于整幅图 —— 别让"确认"变成没反应
            const c: Crop = crop || { unit: "%", x: 0, y: 0, width: 100, height: 100 };
            const blob = await getCroppedImg(img, c);
            if (blob) onCropComplete(blob);
        } catch (e) {
            console.error(e);
        }
    };

    const cropNode = (
        <ReactCrop
            crop={crop}
            onChange={(_, percentCrop) => setCrop(percentCrop)}
            minWidth={24}
            minHeight={24}
        >
            <img
                ref={imgRef}
                alt={t.common.cropper?.title || "Crop"}
                src={imageSrc}
                onLoad={onImageLoad}
                style={
                    zoom > 1
                        ? { width: "100%", display: "block" }
                        : { maxWidth: "100%", maxHeight: "100%", display: "block" }
                }
            />
        </ReactCrop>
    );

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent
                className="left-0 top-0 translate-x-0 translate-y-0 w-screen max-w-none h-screen rounded-none border-0 p-0 gap-0 flex flex-col"
                style={{ height: "100dvh" }}
            >
                <DialogHeader className="shrink-0 flex-row items-center gap-2 space-y-0 px-4 py-2 pr-12 border-b">
                    <DialogTitle className="text-base">
                        {t.common.cropper?.title || "Crop Image"}
                        {pageLabel && <span className="ml-2 text-xs font-normal text-muted-foreground">{pageLabel}</span>}
                    </DialogTitle>
                    <div className="ml-auto flex items-center gap-1">
                        <Button
                            type="button"
                            size="sm"
                            variant={zoom === 1 ? "default" : "outline"}
                            className="h-8 px-2 text-xs"
                            onClick={() => changeZoom(1)}
                        >
                            1×
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={zoom === 2 ? "default" : "outline"}
                            className="h-8 px-2 text-xs"
                            onClick={() => changeZoom(2)}
                        >
                            2×
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 px-2 text-xs"
                            onClick={resetCrop}
                        >
                            全选
                        </Button>
                    </div>
                </DialogHeader>

                {/*
                 * 图片区：
                 * - 1× 用 flex column + flex-1 min-h-0 给图片一个**确定高度**的参照，
                 *   maxHeight:100% 才生效，整图一次放进可视区、不需要滚；
                 * - 2× 恢复 overflow-auto，平移模式下裁剪层 pointer-events:none，
                 *   手指滑动能穿透到这里完成「下滑」。
                 */}
                <div
                    className={"flex-1 min-h-0 bg-black p-2 overflow-auto " + (zoom > 1 ? "" : "flex flex-col")}
                    style={{ overscrollBehavior: "contain" }}
                >
                    {zoom > 1 ? (
                        <div style={{ width: `${zoom * 100}%`, pointerEvents: panMode ? "none" : undefined }}>{cropNode}</div>
                    ) : (
                        <div
                            className="flex-1 min-h-0 w-full flex items-center justify-center"
                            style={{ pointerEvents: panMode ? "none" : undefined }}
                        >
                            {cropNode}
                        </div>
                    )}
                </div>

                <div className="shrink-0 border-t bg-background px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs text-muted-foreground flex-1 min-w-0">
                            {panMode
                                ? "上下滑动查看图片；点「调整选区」继续裁剪"
                                : (t.common.cropper?.hint || "💡 拖动框选；放大后可滑动查看图片")}
                        </p>
                        <Button
                            type="button"
                            variant={panMode ? "default" : "outline"}
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setPanMode((v) => !v)}
                        >
                            {panMode ? "调整选区" : "移动图片"}
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={onClose}>
                            {t.common.cancel || "Cancel"}
                        </Button>
                        <Button type="button" size="sm" onClick={handleConfirm}>
                            {t.common.confirm || "Confirm"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
