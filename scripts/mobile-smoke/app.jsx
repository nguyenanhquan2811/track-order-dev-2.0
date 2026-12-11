import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import PhotoUploadSection, { ViewImageMulti } from "@/shared/components/order/OrderPhotos";
import { WebcamCaptureModal } from "@/shared/components/WebcamCaptureModal";
import { PublicPaymentEvidenceForm } from "@/modules/payments/client/PublicPaymentEvidenceForm";
import { useRealtimeRefresh } from "@/shared/hooks/useRealtimeRefresh";
import { DirtyFormsProvider, useDirtyFormsContext } from "@/shared/context/DirtyFormsContext";
// Relative import intentionally bypasses the UI compression stub for this real encode check.
import { compressImage as realCompressImage } from "../../src/shared/utils/upload-photos-helper";

window.mobileQA = { uploadCalls: 0, compressCalls: 0, deletedIds: [], routerRefreshes: 0,
  refreshCalls: [], evidenceUploads: 0, captures: 0, holdUpload: false };
const qa = window.mobileQA;
qa.encodeRoundTrip = async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 768;
  const context = canvas.getContext("2d");
  context.fillStyle = "#229944"; context.fillRect(0, 0, 1024, 768);
  const original = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
  canvas.width = 0; canvas.height = 0;
  const compressed = await realCompressImage(new File([original], "camera.jpg", { type: "image/jpeg" }), 320, 0.6);
  const url = URL.createObjectURL(compressed);
  try {
    const image = new Image(); image.src = url; await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight, type: compressed.type, size: compressed.size };
  } finally { URL.revokeObjectURL(url); }
};
function ResumeProbe() {
  const [dirty, setDirty] = useState(false);
  useEffect(() => { qa.setDirty = setDirty; }, []);
  useRealtimeRefresh({ isDirty: dirty, debounceMs: 1, minIntervalMs: 10,
    onRefresh: async ids => { qa.refreshCalls.push(ids); } });
  return <output id="resume-dirty">{String(dirty)}</output>;
}
function UploadProbe() {
  const { isAnyDirty } = useDirtyFormsContext();
  return <section id="upload"><output id="upload-dirty">{String(isAnyDirty)}</output>
    <PhotoUploadSection orderId={1} photoType="AFTER_DELIVERY" label="Ảnh giao hàng" />
  </section>;
}
function App() {
  const [ids, setIds] = useState([1, 2]);
  const [camera, setCamera] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => { qa.setIds = setIds; }, []);
  return <>
    <DirtyFormsProvider><UploadProbe /></DirtyFormsProvider>
    <section id="gallery"><ViewImageMulti photoIds={ids} filePaths={ids.map(id => `/original-${id}.jpg`)}
      thumbnailPaths={ids.map(id => `/missing-thumb-${id}.jpg`)} deletePermission /></section>
    <ResumeProbe />
    <button id="open-camera" onClick={() => setCamera(true)}>Camera</button>
    <button id="rerender" onClick={() => setTick(tick + 1)}>Render {tick}</button>
    <WebcamCaptureModal isOpen={camera} onClose={() => setCamera(false)} onCapture={() => { qa.captures += 1; }} />
    <section id="payment"><PublicPaymentEvidenceForm trackingToken="test-only-token" availableAt={null}
      submitted={false} onCompleted={async () => { throw new Error("offline during refresh"); }} /></section>
  </>;
}
createRoot(document.getElementById("root")).render(<App />);
