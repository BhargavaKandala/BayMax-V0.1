@file:Suppress("DEPRECATION")
package `in`.medsociete.companion

import android.annotation.SuppressLint
import android.bluetooth.*
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.util.UUID

class VitalPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext) = listOf<NativeModule>(VitalBluetooth(context), ReportExport(context))
    override fun createViewManagers(context: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

private fun uuid(id: String) = UUID.fromString("0000$id-0000-1000-8000-00805f9b34fb")

// One foreground transfer from a device already paired in Android settings.
@SuppressLint("MissingPermission")
class VitalBluetooth(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    private val main = Handler(Looper.getMainLooper())
    private val adapter get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager).adapter
    private var current: Transfer? = null
    init { context.addLifecycleEventListener(this) }
    override fun getName() = "VitalBluetooth"

    @ReactMethod fun paired(promise: Promise) {
        try {
            val list = Arguments.createArray()
            for (device in adapter.bondedDevices) {
                if (device.type == BluetoothDevice.DEVICE_TYPE_CLASSIC) continue
                list.pushMap(Arguments.createMap().apply {
                    putString("id", device.address)
                    putString("name", (device.name ?: "BLE") + " · " + device.address.takeLast(5))
                })
            }
            promise.resolve(list)
        } catch (e: Exception) { promise.reject("BLE", "Check Bluetooth and Nearby devices access") }
    }

    @ReactMethod fun read(address: String, kind: String, promise: Promise) {
        main.post {
            current?.finish()
            val op = Transfer(kind, promise)
            current = op
            op.start(address)
        }
    }
    @ReactMethod fun cancel() { main.post { current?.finish() } }
    override fun onHostPause() = cancel()
    override fun onHostDestroy() = cancel()
    override fun onHostResume() {}
    override fun invalidate() {
        context.removeLifecycleEventListener(this)
        cancel()
        super.invalidate()
    }

    private inner class Transfer(val kind: String, val promise: Promise) : BluetoothGattCallback() {
        private var gatt: BluetoothGatt? = null
        private val timeout = Runnable { finish() }
        private val control = uuid("2a52")
        private val profile = when (kind) {
            "BP" -> uuid("1810") to uuid("2a35")
            "GLUCOSE" -> uuid("1808") to uuid("2a18")
            else -> uuid("180d") to uuid("2a37")
        }
        private var glucose: ByteArray? = null
        private var requested = false
        private val queue = ArrayDeque<BluetoothGattCharacteristic>()

        fun start(address: String) {
            try {
                val device = adapter.bondedDevices.first { it.address == address }
                main.postDelayed(timeout, 60000)
                gatt = device.connectGatt(context, false, this, BluetoothDevice.TRANSPORT_LE) ?: error("Unavailable")
            } catch (e: Exception) { finish() }
        }

        fun finish(bytes: ByteArray? = null) {
            if (current !== this) return
            current = null
            main.removeCallbacks(timeout)
            runCatching { gatt?.disconnect() }
            runCatching { gatt?.close() }
            if (bytes == null) promise.reject("BLE", "Reading unavailable")
            else promise.resolve(Arguments.createArray().apply { bytes.forEach { pushInt(it.toInt() and 255) } })
        }

        private fun step(block: () -> Unit) {
            main.post {
                if (current === this) try { block() } catch (e: Exception) { finish() }
            }
        }

        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) = step {
            check(status == 0 && state == BluetoothProfile.STATE_CONNECTED && g.discoverServices())
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = step {
            check(status == 0)
            val service = requireNotNull(g.getService(profile.first))
            queue.add(requireNotNull(service.getCharacteristic(profile.second)))
            if (kind == "GLUCOSE") {
                service.getCharacteristic(uuid("2a34"))?.let { queue.add(it) }
                queue.add(requireNotNull(service.getCharacteristic(control)))
            }
            subscribe(g)
        }

        private fun subscribe(g: BluetoothGatt) {
            val c = queue.removeFirst()
            check(g.setCharacteristicNotification(c, true))
            val config = requireNotNull(c.getDescriptor(uuid("2902")))
            config.value = if (c.uuid == control || kind == "BP")
                BluetoothGattDescriptor.ENABLE_INDICATION_VALUE else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            check(g.writeDescriptor(config))
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) = step {
            check(status == 0)
            if (queue.isNotEmpty()) subscribe(g)
            else if (kind == "GLUCOSE") {
                val c = descriptor.characteristic
                check(c.uuid == control)
                c.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                c.value = byteArrayOf(1, 6) // Report last stored record
                requested = true
                check(g.writeCharacteristic(c))
            }
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) = step {
            check(status == 0)
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            changed(c.uuid, c.value?.clone() ?: byteArrayOf())
        }
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
            changed(c.uuid, value)
        }

        private fun changed(id: UUID, bytes: ByteArray) = step {
            if (id == profile.second) {
                if (kind != "GLUCOSE") finish(bytes)
                else if (requested) {
                    check(glucose == null)
                    glucose = bytes
                }
            } else if (id == control && requested) {
                check(bytes.contentEquals(byteArrayOf(6, 0, 1, 1)))
                finish(glucose)
            }
        }
    }
}
