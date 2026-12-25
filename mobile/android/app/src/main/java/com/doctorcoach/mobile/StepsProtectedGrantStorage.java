package com.doctorcoach.mobile;

import android.app.KeyguardManager;
import android.content.Context;
import android.os.UserManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Native-only immutable release journal (foreground LAB recovery only). Ciphertext is in credential-encrypted
 * no-backup storage, with a nonexportable hardware-backed AndroidKeyStore AES
 * key. No plaintext fallback. No per-operation auth/unlocked-screen constraint
 * on THIS release-journal key, because future reconciliation may occur locked.
 * The enrollment signing key remains separately user-authenticated.
 */
final class StepsProtectedGrantStorage implements StepsGrantVault.Storage {
    private static final String ALIAS="doctorcoach.steps.grant.v1";
    private static final byte[] AAD="doctorcoach/steps-grant/aes-gcm/v1".getBytes(StandardCharsets.UTF_8);
    private static final int MAX=256, IV=12, TAG=16;
    private static StepsGrantVault shared;
    private final Context context;
    private final AtomicFile file;

    static synchronized StepsGrantVault shared(Context context) {
        if (shared==null) shared=new StepsGrantVault(new StepsProtectedGrantStorage(context.getApplicationContext()));
        return shared;
    }
    private StepsProtectedGrantStorage(Context context) {
        if (context.isDeviceProtectedStorage()) throw unavailable();
        this.context=context;
        file=new AtomicFile(new File(context.getNoBackupFilesDir(),"steps-grant.v1"));
    }
    private static IllegalStateException unavailable() { return new IllegalStateException("Protected steps storage unavailable"); }

    private void requireDevicePolicy() {
        UserManager user=context.getSystemService(UserManager.class);
        KeyguardManager lock=context.getSystemService(KeyguardManager.class);
        if (user==null || !user.isUserUnlocked() || lock==null || !lock.isDeviceSecure()) throw unavailable();
    }
    private static KeyStore keyStore() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }
    private static SecretKey checkedKey(KeyStore store) throws Exception {
        SecretKey key=(SecretKey)store.getKey(ALIAS,null);
        if (key==null || key.getEncoded()!=null || !KeyProperties.KEY_ALGORITHM_AES.equals(key.getAlgorithm())) throw unavailable();
        KeyInfo info=(KeyInfo)SecretKeyFactory.getInstance(key.getAlgorithm(),"AndroidKeyStore").getKeySpec(key,KeyInfo.class);
        if (!info.isInsideSecureHardware() || info.getKeySize()!=256 ||
                info.getPurposes()!=(KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT) ||
                !Arrays.equals(info.getBlockModes(),new String[]{KeyProperties.BLOCK_MODE_GCM}) ||
                !Arrays.equals(info.getEncryptionPaddings(),new String[]{KeyProperties.ENCRYPTION_PADDING_NONE}))
            throw unavailable();
        return key;
    }
    @Override public byte[] read() throws Exception {
        requireDevicePolicy();
        if (!file.getBaseFile().exists() &&
                !new File(file.getBaseFile().getPath()+".bak").exists() &&
                !new File(file.getBaseFile().getPath()+".new").exists()) return null;
        byte[] bounded=new byte[IV+MAX+TAG+1];
        int count=0;
        try (FileInputStream in=file.openRead()) {
            while (count<bounded.length) {
                int n=in.read(bounded,count,bounded.length-count);
                if(n<0) break;
                count+=n;
            }
        }
        if (count<IV+TAG+1 || count>=bounded.length) throw unavailable();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,checkedKey(keyStore()),new GCMParameterSpec(128,bounded,0,IV));
        cipher.updateAAD(AAD);
        return cipher.doFinal(bounded,IV,count-IV);
    }
    @Override public void write(byte[] bytes) throws Exception {
        requireDevicePolicy();
        if (bytes.length<1 || bytes.length>MAX) throw unavailable();
        KeyStore store=keyStore();
        // Never overwrite a pending/active/release-only journal.
        if (store.containsAlias(ALIAS) || file.getBaseFile().exists()) throw unavailable();
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build());
        gen.generateKey();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,checkedKey(store));
        byte[] iv=cipher.getIV();
        if (iv==null || iv.length!=IV) throw unavailable();
        cipher.updateAAD(AAD);
        byte[] encrypted=cipher.doFinal(bytes);
        FileOutputStream out=file.startWrite();
        try {
            out.write(iv); out.write(encrypted);
            out.getFD().sync();
            file.finishWrite(out);
        } catch (Exception e) {
            file.failWrite(out);
            throw unavailable();
        }
        // AtomicFile may log a failed rename rather than throw. Verify the
        // committed ciphertext through the real protected read, fail closed.
        byte[] verified=read();
        try { if (!Arrays.equals(bytes,verified)) throw unavailable(); }
        finally { if (verified!=null) Arrays.fill(verified,(byte)0); }
    }
    @Override public void clear() throws Exception {
        // Destroy the key BEFORE deleting ciphertext, including backup/temp files.
        KeyStore store=keyStore();
        store.deleteEntry(ALIAS);
        if (store.containsAlias(ALIAS)) throw unavailable();
        file.delete();
        if (file.getBaseFile().exists() || new File(file.getBaseFile().getPath()+".bak").exists() ||
                new File(file.getBaseFile().getPath()+".new").exists()) throw unavailable();
    }
}
