import sharp from 'sharp'

// The panel keeps the finished icons and the active preview. Don't also retain
// libvips pipelines or allocate a full CPU's worth of buffers per open panel.
sharp.cache(false)
sharp.concurrency(2)

export default sharp
