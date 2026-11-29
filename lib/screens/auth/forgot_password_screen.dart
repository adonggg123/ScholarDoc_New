import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../services/auth_service.dart';
import '../../services/password_policy.dart';
import '../../theme/app_theme.dart';
import '../../theme/theme_provider.dart';

typedef ForgotChannelsFn = Future<Map<String, dynamic>> Function({
  required String studentId,
});

typedef ForgotSendOtpFn = Future<Map<String, dynamic>> Function({
  required String studentId,
  required String channel,
});

typedef ForgotVerifyOtpFn = Future<Map<String, dynamic>> Function({
  required String studentId,
  required String otp,
  String? challengeToken,
});

typedef ForgotResetPasswordFn = Future<Map<String, dynamic>> Function({
  required String studentId,
  required String resetToken,
  required String newPassword,
  required String confirmPassword,
});

typedef ForgotPollStatusFn = Future<Map<String, dynamic>?> Function({
  required String studentId,
});

class ForgotPasswordScreen extends StatefulWidget {
  final String? initialStudentId;
  final ForgotChannelsFn? onFetchChannels;
  final ForgotSendOtpFn? onSendOtp;
  final ForgotVerifyOtpFn? onVerifyOtp;
  final ForgotResetPasswordFn? onResetPassword;
  final ForgotPollStatusFn? onPollDeliveryStatus;

  const ForgotPasswordScreen({
    super.key,
    this.initialStudentId,
    this.onFetchChannels,
    this.onSendOtp,
    this.onVerifyOtp,
    this.onResetPassword,
    this.onPollDeliveryStatus,
  });

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  AuthService? _authService;

  // Step tracker: 0 = Account & Method, 1 = Verify OTP, 2 = Set New Password
  int _step = 0;

  // Step 0: Account Lookup & Verification Method Selection
  final _lookupFormKey = GlobalKey<FormState>();
  final _studentIdController = TextEditingController();
  bool _isLookingUp = false;
  bool _isSendingOtp = false;
  bool _accountFound = false;
  String _resolvedStudentId = '';
  String _studentFullName = '';
  String _maskedPhone = 'Not registered';
  String _maskedEmail = 'Not registered';
  bool _smsAvailable = false;
  bool _emailAvailable = false;
  String? _selectedChannel; // 'email' | 'sms'

  // Step 1: 6-digit OTP Verification
  final List<TextEditingController> _otpControllers =
      List.generate(6, (_) => TextEditingController());
  final List<FocusNode> _otpFocusNodes = List.generate(6, (_) => FocusNode());
  final List<FocusNode> _otpKeyNodes = List.generate(6, (_) => FocusNode());
  bool _isVerifyingOtp = false;
  String _deliveryStatus = 'sent'; // 'sending' | 'sent' | 'failed'
  String? _deliveryMessage;
  String? _deliveryError;
  int? _deliveryLatencyMs;
  String? _challengeToken;
  int _expireRemaining = 600;
  int _smsCooldown = 0;
  int _emailCooldown = 0;
  int _telemetryPollCount = 0;
  Timer? _expireTimer;
  Timer? _cooldownTimer;
  Timer? _telemetryTimer;

  // Step 2: Set New Password
  final _resetFormKey = GlobalKey<FormState>();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  final _newPasswordFocus = FocusNode();
  final _confirmPasswordFocus = FocusNode();
  bool _obscureNew = true;
  bool _obscureConfirm = true;
  bool _isResetting = false;
  String _resetToken = '';
  String _verifiedChannel = 'email';

  String? _errorMessage;

  bool get _isEmail => _selectedChannel == 'email';
  int get _activeCooldown => _isEmail ? _emailCooldown : _smsCooldown;
  String get _currentOtp => _otpControllers.map((c) => c.text).join();

  List<String> get _studentIdVariants {
    final raw = (_resolvedStudentId.isNotEmpty
            ? _resolvedStudentId
            : _studentIdController.text)
        .trim();
    if (raw.isEmpty) return const [];
    final stripped = raw.replaceAll('-', '').replaceAll(' ', '');
    return {raw, if (stripped.isNotEmpty) stripped}.toList();
  }

  String get _activeTargetDisplay {
    if (_isEmail) {
      return (_maskedEmail.trim().isNotEmpty &&
              _maskedEmail != 'Not registered')
          ? _maskedEmail
          : 'your registered email';
    }
    return (_maskedPhone.trim().isNotEmpty && _maskedPhone != 'Not registered')
        ? _maskedPhone
        : 'your registered mobile number';
  }

  @override
  void initState() {
    super.initState();
    final prefill = (widget.initialStudentId ?? '').trim();
    if (prefill.isNotEmpty && !AuthService.isAdminIdentifier(prefill)) {
      _studentIdController.text = prefill;
    }
    _studentIdController.addListener(_onStudentIdEdited);
    _newPasswordController.addListener(_onPasswordEdited);
    _confirmPasswordController.addListener(_onPasswordEdited);
  }

  void _onStudentIdEdited() {
    if (!mounted) return;
    if (_accountFound &&
        _studentIdController.text.trim() != _resolvedStudentId) {
      setState(() {
        _accountFound = false;
        _selectedChannel = null;
        _errorMessage = null;
      });
    } else if (_errorMessage != null) {
      setState(() => _errorMessage = null);
    }
  }

  void _onPasswordEdited() {
    if (!mounted) return;
    setState(() {
      if (_errorMessage != null) _errorMessage = null;
    });
  }

  @override
  void dispose() {
    _expireTimer?.cancel();
    _cooldownTimer?.cancel();
    _telemetryTimer?.cancel();
    _studentIdController.removeListener(_onStudentIdEdited);
    _newPasswordController.removeListener(_onPasswordEdited);
    _confirmPasswordController.removeListener(_onPasswordEdited);
    _newPasswordController.clear();
    _confirmPasswordController.clear();
    _studentIdController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    _newPasswordFocus.dispose();
    _confirmPasswordFocus.dispose();
    for (final c in _otpControllers) {
      c.dispose();
    }
    for (final f in _otpFocusNodes) {
      f.dispose();
    }
    for (final k in _otpKeyNodes) {
      k.dispose();
    }
    super.dispose();
  }

  String _cleanError(Object e) {
    var raw = e
        .toString()
        .replaceAll(RegExp(r'^Exception:\s*'), '')
        .trim();
    if (raw.contains('SocketException') ||
        raw.contains('Connection refused') ||
        raw.contains('ClientException') ||
        raw.contains('TimeoutException')) {
      return 'Unable to reach the verification server. Please check your internet connection and try again.';
    }
    return raw.isNotEmpty ? raw : 'An unexpected error occurred. Please try again.';
  }

  void _startTimers() {
    _expireTimer?.cancel();
    _cooldownTimer?.cancel();

    _expireTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return;
      if (_expireRemaining > 0) {
        setState(() => _expireRemaining--);
      } else {
        timer.cancel();
      }
    });

    if (_smsCooldown > 0 || _emailCooldown > 0) {
      _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) return;
        if (_smsCooldown > 0 || _emailCooldown > 0) {
          setState(() {
            if (_smsCooldown > 0) _smsCooldown--;
            if (_emailCooldown > 0) _emailCooldown--;
          });
        } else {
          timer.cancel();
        }
      });
    }
  }

  void _scheduleTelemetryPoll() {
    _telemetryTimer?.cancel();
    if (_telemetryPollCount >= 5) return;
    _telemetryTimer = Timer(const Duration(milliseconds: 1400), () async {
      if (!mounted || _step != 1) return;
      _telemetryPollCount++;
      final pollFn = widget.onPollDeliveryStatus ??
          (_authService ??= AuthService()).getForgotPasswordOtpDeliveryStatus;
      final status = await pollFn(studentId: _resolvedStudentId);
      if (!mounted || status == null) return;

      final liveStatus = (status['deliveryStatus'] as String?) ?? _deliveryStatus;
      final cooldowns = status['channelCooldowns'];
      setState(() {
        _deliveryStatus = liveStatus;
        if (status['deliveryMessage'] is String) {
          _deliveryMessage = status['deliveryMessage'] as String;
        }
        _deliveryError = status['deliveryError'] as String?;
        if (status['deliveryLatencyMs'] is num) {
          _deliveryLatencyMs = (status['deliveryLatencyMs'] as num).toInt();
        }
        if (cooldowns is Map) {
          _smsCooldown = (cooldowns['sms'] as num?)?.toInt() ?? _smsCooldown;
          _emailCooldown =
              (cooldowns['email'] as num?)?.toInt() ?? _emailCooldown;
        }
      });

      if (liveStatus == 'sending') {
        _scheduleTelemetryPoll();
      }
    });
  }

  // ── STEP 0: Lookup Account & Resolve Channels ───────────────────────────
  Future<void> _handleLookupAccount() async {
    if (_isLookingUp || _isSendingOtp) return;
    FocusScope.of(context).unfocus();
    if (!(_lookupFormKey.currentState?.validate() ?? false)) return;

    final enteredId = _studentIdController.text.trim();
    if (AuthService.isAdminIdentifier(enteredId)) {
      setState(() {
        _errorMessage =
            'Forgot Password via OTP is available for student scholar accounts only.';
      });
      return;
    }

    setState(() {
      _isLookingUp = true;
      _errorMessage = null;
    });

    try {
      final fetchFn = widget.onFetchChannels ??
          (_authService ??= AuthService()).getForgotPasswordOtpChannels;
      final res = await fetchFn(studentId: enteredId);
      if (!mounted) return;

      final avail = res['availableChannels'] is Map
          ? res['availableChannels'] as Map
          : const {};
      final canSms = avail['sms'] == true;
      final canEmail = avail['email'] == true;
      final cooldowns = res['channelCooldowns'];

      String? initialChoice;
      if (canEmail && !canSms) {
        initialChoice = 'email';
      } else if (canSms && !canEmail) {
        initialChoice = 'sms';
      }

      setState(() {
        _accountFound = true;
        _resolvedStudentId =
            (res['studentId']?.toString().trim().isNotEmpty ?? false)
                ? res['studentId'].toString().trim()
                : enteredId;
        _studentFullName = (res['fullName'] as String?) ?? 'Student Scholar';
        _maskedPhone = (res['maskedPhone'] as String?) ?? 'Not registered';
        _maskedEmail = (res['maskedEmail'] as String?) ?? 'Not registered';
        _smsAvailable = canSms;
        _emailAvailable = canEmail;
        _selectedChannel = initialChoice;
        if (cooldowns is Map) {
          _smsCooldown = (cooldowns['sms'] as num?)?.toInt() ?? 0;
          _emailCooldown = (cooldowns['email'] as num?)?.toInt() ?? 0;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _accountFound = false;
        _errorMessage = _cleanError(e);
      });
    } finally {
      if (mounted) setState(() => _isLookingUp = false);
    }
  }

  // ── STEP 0 -> 1 & Channel Switch / Resend: Send OTP ─────────────────────
  Future<void> _dispatchOtp({
    required String channel,
    required bool isChannelSwitch,
    required bool fromStepZero,
  }) async {
    if (_isSendingOtp || _isVerifyingOtp) return;
    setState(() {
      _isSendingOtp = true;
      _errorMessage = null;
      if (!fromStepZero) {
        _deliveryStatus = 'sending';
        _deliveryError = null;
        _deliveryMessage = channel == 'email'
            ? 'Sending password reset code via Email...'
            : 'Sending password reset code via SMS...';
      }
    });

    try {
      final sendFn = widget.onSendOtp ??
          (_authService ??= AuthService()).sendForgotPasswordOtp;
      final res = await sendFn(
        studentId: _resolvedStudentId,
        channel: channel,
      );
      if (!mounted) return;

      for (final c in _otpControllers) {
        c.clear();
      }

      final newCooldown = (res['resendCooldown'] as num?)?.toInt() ?? 30;
      final newExpire = (res['expiresIn'] as num?)?.toInt() ?? 600;
      final respStatus = (res['deliveryStatus'] as String?) ?? 'sent';
      final avail = res['availableChannels'];
      final cooldowns = res['channelCooldowns'];

      setState(() {
        _step = 1;
        _selectedChannel = (res['channel'] as String?) ?? channel;
        _expireRemaining = newExpire;
        if (res['challengeToken'] is String &&
            (res['challengeToken'] as String).isNotEmpty) {
          _challengeToken = res['challengeToken'] as String;
        }
        if (cooldowns is Map) {
          _smsCooldown = (cooldowns['sms'] as num?)?.toInt() ?? _smsCooldown;
          _emailCooldown =
              (cooldowns['email'] as num?)?.toInt() ?? _emailCooldown;
        } else if (_selectedChannel == 'email') {
          _emailCooldown = newCooldown;
        } else {
          _smsCooldown = newCooldown;
        }
        if (res['maskedPhone'] is String &&
            (res['maskedPhone'] as String).isNotEmpty) {
          _maskedPhone = res['maskedPhone'] as String;
        }
        if (res['maskedEmail'] is String &&
            (res['maskedEmail'] as String).isNotEmpty) {
          _maskedEmail = res['maskedEmail'] as String;
        }
        if (avail is Map) {
          if (avail['sms'] is bool) _smsAvailable = avail['sms'] as bool;
          if (avail['email'] is bool) _emailAvailable = avail['email'] as bool;
        }
        _deliveryStatus = respStatus;
        _deliveryError = res['deliveryError'] as String?;
        _deliveryLatencyMs = (res['deliveryLatencyMs'] as num?)?.toInt();
        _deliveryMessage = (res['deliveryMessage'] as String?) ??
            (channel == 'email'
                ? 'Reset OTP sent via Email • Check your inbox'
                : 'Reset OTP sent via SMS');
      });

      _startTimers();
      if (respStatus == 'sending') {
        _telemetryPollCount = 0;
        _scheduleTelemetryPoll();
      }

      if (!fromStepZero && mounted) {
        final snackText = channel == 'email'
            ? (isChannelSwitch
                ? 'Switched to Email — code sent to $_activeTargetDisplay.'
                : 'A new password reset code was sent via Email.')
            : (isChannelSwitch
                ? 'Switched to SMS — code sent to $_activeTargetDisplay.'
                : 'A new password reset code was sent via SMS.');
        ScaffoldMessenger.of(context).hideCurrentSnackBar();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(snackText),
            backgroundColor: const Color(0xFF0F3260),
            behavior: SnackBarBehavior.floating,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      final cleaned = _cleanError(e);
      final isCooldown = cleaned.toLowerCase().contains('please wait') ||
          cleaned.toLowerCase().contains('rate limit');
      setState(() {
        _errorMessage = cleaned;
        if (!fromStepZero && !isCooldown) {
          _deliveryStatus = 'failed';
          _deliveryError = cleaned;
        }
      });
    } finally {
      if (mounted) setState(() => _isSendingOtp = false);
    }
  }

  Future<void> _selectChannelInOtpStep(String targetChannel) async {
    if (_isSendingOtp || _isVerifyingOtp) return;
    final normalized = targetChannel == 'sms' ? 'sms' : 'email';
    if (normalized == 'email' && !_emailAvailable) {
      setState(() {
        _errorMessage =
            'No valid email address is registered on your account. Please verify via SMS.';
      });
      return;
    }
    if (normalized == 'sms' && !_smsAvailable) {
      setState(() {
        _errorMessage =
            'No valid Philippine mobile number is registered on your account. Please verify via Email.';
      });
      return;
    }
    if (normalized == _selectedChannel) {
      if (_deliveryStatus == 'failed' && _activeCooldown <= 0) {
        await _dispatchOtp(
          channel: normalized,
          isChannelSwitch: false,
          fromStepZero: false,
        );
      }
      return;
    }

    final targetCooldown = normalized == 'email' ? _emailCooldown : _smsCooldown;
    setState(() {
      _selectedChannel = normalized;
      _errorMessage = null;
    });
    if (targetCooldown <= 0) {
      await _dispatchOtp(
        channel: normalized,
        isChannelSwitch: true,
        fromStepZero: false,
      );
    } else {
      setState(() {
        _deliveryStatus = 'sent';
        _deliveryError = null;
        _deliveryMessage = normalized == 'email'
            ? 'Code already sent via Email • Check your inbox'
            : 'Code already sent via SMS • Check your messages';
      });
    }
  }

  // ── STEP 1 -> 2: Verify 6-Digit OTP ─────────────────────────────────────
  Future<void> _handleVerifyOtp() async {
    if (_isVerifyingOtp || _isSendingOtp) return;
    final otp = _currentOtp.trim();
    if (otp.length != 6) {
      setState(() {
        _errorMessage = _isEmail
            ? 'Please enter all 6 digits of the code sent to your email.'
            : 'Please enter all 6 digits of the code sent to your mobile number.';
      });
      return;
    }
    if (_expireRemaining <= 0) {
      setState(() {
        _errorMessage =
            'This verification code has expired. Please tap "Resend Code" to receive a new one.';
      });
      return;
    }

    setState(() {
      _isVerifyingOtp = true;
      _errorMessage = null;
    });

    try {
      final verifyFn = widget.onVerifyOtp ??
          (_authService ??= AuthService()).verifyForgotPasswordOtp;
      final res = await verifyFn(
        studentId: _resolvedStudentId,
        otp: otp,
        challengeToken: _challengeToken,
      );
      if (!mounted) return;

      final token = (res['resetToken'] ?? '').toString().trim();
      final channel =
          (res['channel'] ?? _selectedChannel ?? 'email').toString().trim();
      if (res['verified'] != true || token.isEmpty) {
        throw Exception('OTP verification could not be confirmed. Please try again.');
      }

      _expireTimer?.cancel();
      _cooldownTimer?.cancel();
      _telemetryTimer?.cancel();
      try {
        HapticFeedback.mediumImpact();
      } catch (_) {}

      setState(() {
        _resetToken = token;
        _verifiedChannel = channel;
        _step = 2;
        _errorMessage = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _errorMessage = _cleanError(e));
    } finally {
      if (mounted) setState(() => _isVerifyingOtp = false);
    }
  }

  // ── STEP 2: Submit New Password ─────────────────────────────────────────
  Future<void> _handleResetPassword() async {
    if (_isResetting) return;
    FocusScope.of(context).unfocus();
    if (!(_resetFormKey.currentState?.validate() ?? false)) return;

    if (_resetToken.trim().isEmpty) {
      setState(() {
        _errorMessage =
            'OTP verification is required before resetting your password.';
      });
      return;
    }

    setState(() {
      _isResetting = true;
      _errorMessage = null;
    });

    try {
      final resetFn = widget.onResetPassword ??
          (_authService ??= AuthService()).resetForgottenStudentPassword;
      await resetFn(
        studentId: _resolvedStudentId,
        resetToken: _resetToken,
        newPassword: _newPasswordController.text,
        confirmPassword: _confirmPasswordController.text,
      );

      _newPasswordController.clear();
      _confirmPasswordController.clear();
      try {
        HapticFeedback.mediumImpact();
      } catch (_) {}

      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _errorMessage = _cleanError(e));
    } finally {
      if (mounted) setState(() => _isResetting = false);
    }
  }

  void _onDigitChanged(int index, String value) {
    if (value.length > 1) {
      final digits = value.replaceAll(RegExp(r'\D'), '');
      if (digits.isEmpty) {
        _otpControllers[index].clear();
        return;
      }
      if (digits.length == 2) {
        final newDigit = digits.substring(digits.length - 1);
        _otpControllers[index].value = TextEditingValue(
          text: newDigit,
          selection: const TextSelection.collapsed(offset: 1),
        );
        if (index < 5) {
          _otpFocusNodes[index + 1].requestFocus();
        } else {
          _otpFocusNodes[index].unfocus();
          if (_currentOtp.length == 6) _handleVerifyOtp();
        }
        return;
      }
      for (int i = 0; i < 6 && i < digits.length; i++) {
        _otpControllers[i].text = digits[i];
      }
      if (digits.length >= 6) {
        _otpFocusNodes[5].unfocus();
        _handleVerifyOtp();
      } else {
        _otpFocusNodes[digits.length].requestFocus();
      }
      return;
    }

    if (value.isNotEmpty) {
      if (index < 5) {
        _otpFocusNodes[index + 1].requestFocus();
      } else {
        _otpFocusNodes[index].unfocus();
        if (_currentOtp.length == 6) _handleVerifyOtp();
      }
    }
  }

  String _formatDuration(int seconds) {
    final m = seconds ~/ 60;
    final s = seconds % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  Color _accentIconColor(BuildContext context) =>
      context.isDark ? const Color(0xFFFBC02D) : AppTheme.primaryColor;

  Color _strengthColor(PasswordStrengthLevel level) {
    switch (level) {
      case PasswordStrengthLevel.weak:
        return AppTheme.error;
      case PasswordStrengthLevel.fair:
        return const Color(0xFFF59E0B);
      case PasswordStrengthLevel.good:
        return const Color(0xFF2563EB);
      case PasswordStrengthLevel.strong:
        return AppTheme.success;
      case PasswordStrengthLevel.empty:
        return Colors.grey;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.bgC,
      appBar: AppBar(
        title: const Text('Forgot Password'),
        backgroundColor: context.surfaceC,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        leading: IconButton(
          icon: Icon(LucideIcons.arrowLeft, color: context.textPri),
          onPressed: () {
            if (_step == 1) {
              setState(() {
                _step = 0;
                _errorMessage = null;
              });
            } else {
              Navigator.of(context).pop(false);
            }
          },
        ),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _buildHeaderBanner(context),
                  const SizedBox(height: 16),
                  _buildStepIndicator(context),
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: context.surfaceC,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: context.crispBorder, width: 1.5),
                      boxShadow: AppTheme.softShadow,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_errorMessage != null) ...[
                          _buildErrorBanner(context, _errorMessage!),
                          const SizedBox(height: 16),
                        ],
                        if (_step == 0) _buildAccountAndMethodStep(context),
                        if (_step == 1) _buildOtpStep(context),
                        if (_step == 2) _buildNewPasswordStep(context),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHeaderBanner(BuildContext context) {
    final String title = _step == 0
        ? 'Recover Your Scholar Account'
        : (_step == 1
            ? 'Verify Your Identity'
            : 'Create a New Password');
    final String subtitle = _step == 0
        ? 'Enter your Student ID and choose Email or SMS to receive a secure 6-digit password reset code.'
        : (_step == 1
            ? 'Enter the 6-digit code sent to $_activeTargetDisplay to unlock password reset.'
            : 'Choose a strong private password that only you know for Student ID $_resolvedStudentId.');

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF0A2446), Color(0xFF0F3260), Color(0xFF1E3A8A)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: const Color(0xFFFBC02D).withValues(alpha: 0.5),
          width: 1.5,
        ),
        boxShadow: [
          BoxShadow(
            color: AppTheme.primaryColor.withValues(alpha: 0.2),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: const Color(0xFFFBC02D).withValues(alpha: 0.18),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: const Color(0xFFFBC02D).withValues(alpha: 0.45),
              ),
            ),
            child: Icon(
              _step == 2 ? LucideIcons.keyRound : LucideIcons.shieldCheck,
              color: const Color(0xFFFBC02D),
              size: 22,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFBC02D).withValues(alpha: 0.2),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Text(
                    'PASSWORD RECOVERY',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.7,
                      color: Color(0xFFFDE047),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.45,
                    color: Colors.white.withValues(alpha: 0.85),
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStepIndicator(BuildContext context) {
    final steps = ['1. Account', '2. Verify OTP', '3. New Password'];
    return Row(
      children: List.generate(steps.length, (i) {
        final bool isActive = _step == i;
        final bool isDone = _step > i;
        return Expanded(
          child: Container(
            margin: EdgeInsets.only(right: i < steps.length - 1 ? 8 : 0),
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
            decoration: BoxDecoration(
              color: isActive
                  ? AppTheme.primaryColor
                  : (isDone
                      ? AppTheme.success.withValues(alpha: 0.14)
                      : context.surfaceC),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: isActive
                    ? AppTheme.primaryColor
                    : (isDone ? AppTheme.success : context.crispBorder),
              ),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (isDone) ...[
                  const Icon(
                    LucideIcons.checkCircle2,
                    size: 13,
                    color: AppTheme.success,
                  ),
                  const SizedBox(width: 4),
                ],
                Flexible(
                  child: Text(
                    steps[i],
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.inter(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: isActive
                          ? Colors.white
                          : (isDone ? AppTheme.success : context.textSec),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      }),
    );
  }

  // ── STEP 0 WIDGET ───────────────────────────────────────────────────────
  Widget _buildAccountAndMethodStep(BuildContext context) {
    final bool isDark = context.isDark;
    final bool canSend = _accountFound &&
        !_isSendingOtp &&
        _selectedChannel != null &&
        (_emailAvailable || _smsAvailable);

    final String sendLabel = _selectedChannel == 'email'
        ? 'Send Reset Code via Email'
        : (_selectedChannel == 'sms'
            ? 'Send Reset Code via SMS'
            : 'Select Email or SMS to Continue');

    return Form(
      key: _lookupFormKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _buildFieldLabel(context, 'Student ID Number *'),
          TextFormField(
            key: const Key('forgot_student_id_field'),
            controller: _studentIdController,
            keyboardType: TextInputType.text,
            textInputAction: TextInputAction.search,
            onFieldSubmitted: (_) => _handleLookupAccount(),
            style: TextStyle(
              fontSize: 14.5,
              fontWeight: FontWeight.w600,
              color: context.textPri,
            ),
            decoration: InputDecoration(
              prefixIcon: Icon(
                LucideIcons.badge,
                size: 16,
                color: _accentIconColor(context),
              ),
              hintText: 'e.g. 2023305322',
              filled: true,
              fillColor: context.bgC,
              contentPadding:
                  const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide.none,
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide(color: context.crispBorder),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide:
                    const BorderSide(color: Color(0xFFFBC02D), width: 2),
              ),
              errorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: AppTheme.error),
              ),
            ),
            validator: (v) => (v == null || v.trim().isEmpty)
                ? 'Please enter your Student ID'
                : null,
          ),
          const SizedBox(height: 14),

          if (!_accountFound)
            SizedBox(
              height: 50,
              child: ElevatedButton.icon(
                key: const Key('forgot_lookup_button'),
                onPressed: _isLookingUp ? null : _handleLookupAccount,
                icon: _isLookingUp
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(LucideIcons.search, size: 17),
                label: Text(
                  _isLookingUp ? 'Searching Account...' : 'Find My Account',
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppTheme.primaryColor,
                  foregroundColor: Colors.white,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
              ),
            ),

          if (_accountFound) ...[
            // Confirmed account badge
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppTheme.success.withValues(alpha: isDark ? 0.16 : 0.08),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: AppTheme.success.withValues(alpha: 0.4),
                ),
              ),
              child: Row(
                children: [
                  const Icon(
                    LucideIcons.checkCircle2,
                    size: 18,
                    color: AppTheme.success,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _studentFullName,
                          style: GoogleFonts.inter(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: context.textPri,
                          ),
                        ),
                        Text(
                          'Student ID: $_resolvedStudentId',
                          style: GoogleFonts.inter(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                            color: context.textSec,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            Text(
              'Choose Verification Method',
              style: GoogleFonts.inter(
                fontSize: 14.5,
                fontWeight: FontWeight.w800,
                color: context.textPri,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Select where you would like to receive your 6-digit password reset code:',
              style: GoogleFonts.inter(
                fontSize: 12,
                color: context.textSec,
                height: 1.4,
              ),
            ),
            const SizedBox(height: 12),

            _buildMethodCard(
              context: context,
              cardKey: const Key('forgot_method_email'),
              title: 'Email Address',
              badge: 'Fast Inbox',
              badgeBg: isDark
                  ? const Color(0xFF1E3A8A).withValues(alpha: 0.4)
                  : const Color(0xFFEFF6FF),
              badgeFg: isDark
                  ? const Color(0xFF93C5FD)
                  : const Color(0xFF1E40AF),
              target: _maskedEmail,
              description:
                  'Receive your 6-digit reset code in your registered email',
              icon: LucideIcons.mail,
              isSelected: _selectedChannel == 'email',
              isEnabled: _emailAvailable,
              onTap: () {
                if (!_emailAvailable || _isSendingOtp) return;
                setState(() {
                  _selectedChannel = 'email';
                  _errorMessage = null;
                });
              },
            ),
            const SizedBox(height: 10),

            _buildMethodCard(
              context: context,
              cardKey: const Key('forgot_method_sms'),
              title: 'SMS / Mobile Number',
              badge: 'Instant SMS',
              badgeBg: isDark
                  ? const Color(0xFF92400E).withValues(alpha: 0.35)
                  : const Color(0xFFFEF3C7),
              badgeFg: isDark
                  ? const Color(0xFFFDE68A)
                  : const Color(0xFF92400E),
              target: _maskedPhone,
              description:
                  'Receive your 6-digit reset code via SMS on your mobile',
              icon: LucideIcons.messageSquare,
              isSelected: _selectedChannel == 'sms',
              isEnabled: _smsAvailable,
              onTap: () {
                if (!_smsAvailable || _isSendingOtp) return;
                setState(() {
                  _selectedChannel = 'sms';
                  _errorMessage = null;
                });
              },
            ),
            const SizedBox(height: 18),

            SizedBox(
              height: 52,
              child: ElevatedButton.icon(
                key: const Key('forgot_send_otp_button'),
                onPressed: canSend
                    ? () => _dispatchOtp(
                          channel: _selectedChannel!,
                          isChannelSwitch: false,
                          fromStepZero: true,
                        )
                    : null,
                icon: _isSendingOtp
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.2,
                          color: Color(0xFF0A1931),
                        ),
                      )
                    : Icon(
                        _selectedChannel == 'email'
                            ? LucideIcons.mail
                            : (_selectedChannel == 'sms'
                                ? LucideIcons.send
                                : LucideIcons.shieldCheck),
                        size: 17,
                      ),
                label: Text(
                  _isSendingOtp ? 'Sending Code...' : sendLabel,
                  style: GoogleFonts.inter(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFFBC02D),
                  foregroundColor: const Color(0xFF0A1931),
                  disabledBackgroundColor: context.crispBorder,
                  disabledForegroundColor: context.textSec,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  // ── STEP 1 WIDGET (OTP ENTRY) ───────────────────────────────────────────
  Widget _buildOtpStep(BuildContext context) {
    final bool isDark = context.isDark;
    final bool isExpired = _expireRemaining <= 0;
    final String alternateChannel = _isEmail ? 'sms' : 'email';
    final bool canSwitchAlternate =
        _isEmail ? _smsAvailable : _emailAvailable;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Channel switcher
        Container(
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(
            color: context.bgC,
            borderRadius: BorderRadius.circular(13),
            border: Border.all(color: context.crispBorder),
          ),
          child: Row(
            children: [
              _buildOtpChannelTab(
                context: context,
                channel: 'email',
                icon: LucideIcons.mail,
                title: 'Email',
                subtitle: 'Fast Inbox',
                isAvailable: _emailAvailable,
              ),
              const SizedBox(width: 4),
              _buildOtpChannelTab(
                context: context,
                channel: 'sms',
                icon: LucideIcons.phone,
                title: 'SMS',
                subtitle: 'Mobile Text',
                isAvailable: _smsAvailable,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Masked destination chip
        Center(
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              color: context.bgC,
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: context.crispBorder),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  _isEmail ? LucideIcons.mail : LucideIcons.smartphone,
                  size: 14,
                  color: _accentIconColor(context),
                ),
                const SizedBox(width: 7),
                Flexible(
                  child: Text(
                    _activeTargetDisplay,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.inter(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: context.textPri,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),

        _buildDeliveryStatusBanner(context),
        const SizedBox(height: 20),

        // 6-digit OTP Boxes
        LayoutBuilder(
          builder: (context, constraints) {
            final boxWidth = ((constraints.maxWidth - 40) / 6).clamp(38.0, 50.0);
            return Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: List.generate(6, (index) {
                final hasValue = _otpControllers[index].text.isNotEmpty;
                return SizedBox(
                  width: boxWidth,
                  height: 54,
                  child: KeyboardListener(
                    focusNode: _otpKeyNodes[index],
                    onKeyEvent: (event) {
                      if (event is KeyDownEvent &&
                          event.logicalKey == LogicalKeyboardKey.backspace &&
                          _otpControllers[index].text.isEmpty &&
                          index > 0) {
                        _otpControllers[index - 1].clear();
                        _otpFocusNodes[index - 1].requestFocus();
                        setState(() {});
                      }
                    },
                    child: TextField(
                      key: Key('forgot_otp_digit_$index'),
                      controller: _otpControllers[index],
                      focusNode: _otpFocusNodes[index],
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.center,
                      maxLength: 6,
                      inputFormatters: [
                        FilteringTextInputFormatter.digitsOnly,
                      ],
                      style: GoogleFonts.inter(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                        color: context.textPri,
                      ),
                      decoration: InputDecoration(
                        counterText: '',
                        filled: true,
                        fillColor: hasValue
                            ? (isDark
                                ? const Color(0xFF1E293B)
                                : const Color(0xFFFFFBEB))
                            : context.bgC,
                        contentPadding: EdgeInsets.zero,
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: BorderSide(
                            color: hasValue
                                ? const Color(0xFFFBC02D)
                                : context.crispBorder,
                            width: hasValue ? 1.8 : 1.3,
                          ),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: const BorderSide(
                            color: Color(0xFFFBC02D),
                            width: 2.2,
                          ),
                        ),
                      ),
                      onChanged: (val) {
                        setState(() => _errorMessage = null);
                        _onDigitChanged(index, val);
                      },
                    ),
                  ),
                );
              }),
            );
          },
        ),
        const SizedBox(height: 16),

        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              LucideIcons.clock,
              size: 14,
              color: isExpired ? AppTheme.error : context.textSec,
            ),
            const SizedBox(width: 6),
            Text(
              isExpired
                  ? 'Code expired'
                  : 'Code expires in ${_formatDuration(_expireRemaining)}',
              style: GoogleFonts.inter(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: isExpired ? AppTheme.error : context.textSec,
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),

        SizedBox(
          height: 52,
          child: ElevatedButton.icon(
            key: const Key('forgot_verify_otp_button'),
            onPressed:
                (_isVerifyingOtp || _isSendingOtp) ? null : _handleVerifyOtp,
            icon: _isVerifyingOtp
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.2,
                      color: Color(0xFF0A1931),
                    ),
                  )
                : const Icon(LucideIcons.shieldCheck, size: 18),
            label: Text(
              _isVerifyingOtp ? 'VERIFYING CODE...' : 'VERIFY CODE',
              style: GoogleFonts.inter(
                fontSize: 13.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 0.4,
              ),
            ),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFFBC02D),
              foregroundColor: const Color(0xFF0F3260),
              elevation: 0,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
            ),
          ),
        ),
        const SizedBox(height: 16),

        Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 4,
          runSpacing: 4,
          children: [
            Text(
              _isEmail ? "Didn't receive Email?" : "Didn't receive SMS?",
              style: GoogleFonts.inter(fontSize: 12.5, color: context.textSec),
            ),
            InkWell(
              key: const Key('forgot_resend_button'),
              onTap: (_activeCooldown > 0 || _isSendingOtp)
                  ? null
                  : () => _dispatchOtp(
                        channel: _selectedChannel ?? 'email',
                        isChannelSwitch: false,
                        fromStepZero: false,
                      ),
              child: Text(
                _activeCooldown > 0
                    ? 'Resend in ${_activeCooldown}s'
                    : 'Resend Code',
                style: GoogleFonts.inter(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                  color: _activeCooldown > 0
                      ? context.textSec
                      : _accentIconColor(context),
                  decoration: _activeCooldown > 0
                      ? TextDecoration.none
                      : TextDecoration.underline,
                ),
              ),
            ),
            if (canSwitchAlternate) ...[
              Text(
                'or',
                style:
                    GoogleFonts.inter(fontSize: 12.5, color: context.textSec),
              ),
              InkWell(
                key: const Key('forgot_quick_switch_button'),
                onTap: _isSendingOtp
                    ? null
                    : () => _selectChannelInOtpStep(alternateChannel),
                child: Text(
                  _isEmail ? 'Send via SMS' : 'Send via Email',
                  style: GoogleFonts.inter(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: isDark
                        ? const Color(0xFF93C5FD)
                        : const Color(0xFF1D4ED8),
                    decoration: TextDecoration.underline,
                  ),
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }

  // ── STEP 2 WIDGET (NEW PASSWORD FORM) ───────────────────────────────────
  Widget _buildNewPasswordStep(BuildContext context) {
    final bool isDark = context.isDark;
    final newPassword = _newPasswordController.text;
    final confirmPassword = _confirmPasswordController.text;
    final strength = PasswordPolicy.evaluateStrength(newPassword);

    final bool ruleLength = PasswordPolicy.hasMinLength(newPassword);
    final bool ruleCase = PasswordPolicy.hasUppercase(newPassword) &&
        PasswordPolicy.hasLowercase(newPassword);
    final bool ruleDigit = PasswordPolicy.hasDigit(newPassword);
    final bool ruleNotId = newPassword.isNotEmpty &&
        PasswordPolicy.isNotStudentId(newPassword, _studentIdVariants);
    final bool ruleNoSpaces = newPassword.isNotEmpty &&
        PasswordPolicy.hasNoEdgeWhitespace(newPassword);
    final bool confirmMatches = confirmPassword.isNotEmpty &&
        newPassword.isNotEmpty &&
        confirmPassword == newPassword;

    final channelLabel = _verifiedChannel == 'sms' ? 'SMS' : 'Email';

    return Form(
      key: _resetFormKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: AppTheme.success.withValues(alpha: isDark ? 0.16 : 0.08),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: AppTheme.success.withValues(alpha: 0.4),
              ),
            ),
            child: Row(
              children: [
                const Icon(
                  LucideIcons.checkCircle2,
                  size: 16,
                  color: AppTheme.success,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Identity verified via $channelLabel OTP. Set your new password below.',
                    style: GoogleFonts.inter(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: isDark
                          ? const Color(0xFF86EFAC)
                          : const Color(0xFF15803D),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),

          _buildFieldLabel(context, 'New Password *'),
          TextFormField(
            key: const Key('forgot_new_password_field'),
            controller: _newPasswordController,
            focusNode: _newPasswordFocus,
            obscureText: _obscureNew,
            autocorrect: false,
            enableSuggestions: false,
            textInputAction: TextInputAction.next,
            onFieldSubmitted: (_) => _confirmPasswordFocus.requestFocus(),
            style: TextStyle(
              fontSize: 14.5,
              fontWeight: FontWeight.w600,
              color: context.textPri,
            ),
            decoration: _passwordFieldDecoration(
              context: context,
              icon: LucideIcons.keyRound,
              hintText: 'Create a strong new password',
              obscured: _obscureNew,
              toggleKey: const Key('forgot_toggle_new_password'),
              onToggle: () => setState(() => _obscureNew = !_obscureNew),
            ),
            validator: (val) => PasswordPolicy.validateNewPassword(
              val,
              studentIds: _studentIdVariants,
            ),
          ),

          if (newPassword.isNotEmpty) ...[
            const SizedBox(height: 12),
            _buildStrengthMeter(context, strength),
          ],
          const SizedBox(height: 14),

          _buildRequirementsCard(
            context: context,
            ruleLength: ruleLength,
            ruleCase: ruleCase,
            ruleDigit: ruleDigit,
            ruleNotId: ruleNotId,
            ruleNoSpaces: ruleNoSpaces,
          ),
          const SizedBox(height: 18),

          _buildFieldLabel(context, 'Confirm New Password *'),
          TextFormField(
            key: const Key('forgot_confirm_password_field'),
            controller: _confirmPasswordController,
            focusNode: _confirmPasswordFocus,
            obscureText: _obscureConfirm,
            autocorrect: false,
            enableSuggestions: false,
            textInputAction: TextInputAction.done,
            onFieldSubmitted: (_) => _handleResetPassword(),
            style: TextStyle(
              fontSize: 14.5,
              fontWeight: FontWeight.w600,
              color: context.textPri,
            ),
            decoration: _passwordFieldDecoration(
              context: context,
              icon: LucideIcons.shieldCheck,
              hintText: 'Re-enter your new password',
              obscured: _obscureConfirm,
              toggleKey: const Key('forgot_toggle_confirm_password'),
              onToggle: () =>
                  setState(() => _obscureConfirm = !_obscureConfirm),
            ),
            validator: (val) => PasswordPolicy.validateConfirmPassword(
              val,
              _newPasswordController.text,
            ),
          ),

          if (confirmPassword.isNotEmpty) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(
                  confirmMatches
                      ? LucideIcons.checkCircle2
                      : LucideIcons.alertCircle,
                  size: 14,
                  color: confirmMatches ? AppTheme.success : AppTheme.error,
                ),
                const SizedBox(width: 6),
                Text(
                  confirmMatches
                      ? 'Passwords match'
                      : 'Passwords do not match yet',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: confirmMatches ? AppTheme.success : AppTheme.error,
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 22),

          SizedBox(
            height: 52,
            child: ElevatedButton.icon(
              key: const Key('forgot_reset_submit_button'),
              onPressed: _isResetting ? null : _handleResetPassword,
              icon: _isResetting
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(LucideIcons.shieldCheck, size: 18),
              label: Text(
                _isResetting ? 'Resetting Password...' : 'Reset Password',
                style: const TextStyle(
                  fontSize: 14.5,
                  fontWeight: FontWeight.w800,
                ),
              ),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppTheme.primaryColor,
                foregroundColor: Colors.white,
                elevation: 1,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ── SHARED UI HELPERS ───────────────────────────────────────────────────
  Widget _buildMethodCard({
    required BuildContext context,
    required Key cardKey,
    required String title,
    required String badge,
    required Color badgeBg,
    required Color badgeFg,
    required String target,
    required String description,
    required IconData icon,
    required bool isSelected,
    required bool isEnabled,
    required VoidCallback onTap,
  }) {
    final bool isDark = context.isDark;
    final Color activeBorder =
        isDark ? const Color(0xFFFBC02D) : const Color(0xFF0F3260);

    return GestureDetector(
      key: cardKey,
      onTap: isEnabled ? onTap : null,
      child: Opacity(
        opacity: isEnabled ? 1.0 : 0.52,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: isSelected
                ? (isDark
                    ? const Color(0xFFFBC02D).withValues(alpha: 0.1)
                    : const Color(0xFFF8FAFC))
                : context.bgC,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isSelected ? activeBorder : context.crispBorder,
              width: isSelected ? 2.0 : 1.2,
            ),
          ),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: isSelected
                      ? activeBorder.withValues(alpha: isDark ? 0.2 : 0.1)
                      : context.surfaceC,
                  borderRadius: BorderRadius.circular(11),
                  border: Border.all(color: context.crispBorder),
                ),
                child: Icon(
                  icon,
                  size: 19,
                  color: isSelected ? activeBorder : context.textSec,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.inter(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w800,
                              color: context.textPri,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: isEnabled ? badgeBg : context.surfaceC,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            isEnabled ? badge : 'Not linked',
                            style: GoogleFonts.inter(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: isEnabled ? badgeFg : context.textSec,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      target,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: isEnabled ? activeBorder : context.textSec,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      description,
                      style: GoogleFonts.inter(
                        fontSize: 11,
                        color: context.textSec,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(
                isSelected ? LucideIcons.checkCircle2 : LucideIcons.circle,
                size: 20,
                color: isSelected
                    ? const Color(0xFF16A34A)
                    : context.crispBorder,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildOtpChannelTab({
    required BuildContext context,
    required String channel,
    required IconData icon,
    required String title,
    required String subtitle,
    required bool isAvailable,
  }) {
    final bool isSelected = _selectedChannel == channel;
    final bool isDark = context.isDark;

    return Expanded(
      child: GestureDetector(
        key: Key('forgot_channel_$channel'),
        onTap: () => _selectChannelInOtpStep(channel),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: isSelected
                ? (isDark ? const Color(0xFF1E293B) : Colors.white)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: isSelected
                  ? (isDark
                      ? const Color(0xFFFBC02D)
                      : const Color(0xFF0F3260))
                  : Colors.transparent,
              width: isSelected ? 1.4 : 1.0,
            ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 15,
                color: !isAvailable
                    ? context.textSec.withValues(alpha: 0.5)
                    : (isSelected
                        ? _accentIconColor(context)
                        : context.textSec),
              ),
              const SizedBox(width: 7),
              Flexible(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        fontSize: 12.5,
                        fontWeight:
                            isSelected ? FontWeight.w800 : FontWeight.w600,
                        color: !isAvailable
                            ? context.textSec.withValues(alpha: 0.5)
                            : (isSelected ? context.textPri : context.textSec),
                      ),
                    ),
                    Text(
                      isAvailable ? subtitle : 'Not linked',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        fontSize: 10,
                        fontWeight: FontWeight.w500,
                        color: context.textSec,
                      ),
                    ),
                  ],
                ),
              ),
              if (isSelected) ...[
                const SizedBox(width: 4),
                const Icon(
                  LucideIcons.checkCircle2,
                  size: 13,
                  color: Color(0xFF16A34A),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildDeliveryStatusBanner(BuildContext context) {
    final bool isDark = context.isDark;
    final bool isSending = _deliveryStatus == 'sending' || _isSendingOtp;
    final bool isFailed = !isSending && _deliveryStatus == 'failed';

    final Color bgColor = isSending
        ? (isDark
            ? const Color(0xFF1D4ED8).withValues(alpha: 0.18)
            : const Color(0xFFEFF6FF))
        : (isFailed
            ? (isDark
                ? const Color(0xFFB45309).withValues(alpha: 0.2)
                : const Color(0xFFFFFBEB))
            : (isDark
                ? const Color(0xFF15803D).withValues(alpha: 0.18)
                : const Color(0xFFF0FDF4)));
    final Color borderColor = isSending
        ? (isDark ? const Color(0xFF3B82F6) : const Color(0xFFBFDBFE))
        : (isFailed
            ? (isDark ? const Color(0xFFF59E0B) : const Color(0xFFFDE68A))
            : (isDark ? const Color(0xFF22C55E) : const Color(0xFFBBF7D0)));
    final Color accentColor = isSending
        ? (isDark ? const Color(0xFF93C5FD) : const Color(0xFF1D4ED8))
        : (isFailed
            ? (isDark ? const Color(0xFFFCD34D) : const Color(0xFFB45309))
            : (isDark ? const Color(0xFF86EFAC) : const Color(0xFF15803D)));

    String statusLabel;
    if (isSending) {
      statusLabel = (_deliveryMessage != null && _deliveryMessage!.isNotEmpty)
          ? _deliveryMessage!
          : (_isEmail ? 'Sending OTP via Email...' : 'Sending OTP via SMS...');
    } else if (isFailed) {
      statusLabel = (_deliveryError != null && _deliveryError!.isNotEmpty)
          ? _deliveryError!
          : 'Delivery delayed or failed';
    } else {
      final speedTag = (_deliveryLatencyMs != null && _deliveryLatencyMs! > 0)
          ? ' (${(_deliveryLatencyMs! / 1000).toStringAsFixed(1)}s)'
          : '';
      statusLabel = (_deliveryMessage != null && _deliveryMessage!.isNotEmpty)
          ? '$_deliveryMessage$speedTag'
          : (_isEmail
              ? 'Email OTP Sent$speedTag • Check your inbox'
              : 'SMS OTP Sent$speedTag • Ready to verify');
    }

    return Container(
      key: const Key('forgot_delivery_status_banner'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        children: [
          if (isSending)
            SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: accentColor,
              ),
            )
          else
            Icon(
              isFailed ? LucideIcons.alertCircle : LucideIcons.checkCircle2,
              size: 15,
              color: accentColor,
            ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              statusLabel,
              style: GoogleFonts.inter(
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                color: accentColor,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildErrorBanner(BuildContext context, String message) {
    return Container(
      key: const Key('forgot_error_banner'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppTheme.error.withValues(alpha: context.isDark ? 0.16 : 0.08),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppTheme.error.withValues(alpha: 0.4)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 1),
            child: Icon(
              LucideIcons.alertCircle,
              size: 16,
              color: AppTheme.error,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 12.5,
                height: 1.4,
                fontWeight: FontWeight.w600,
                color: context.isDark
                    ? const Color(0xFFFCA5A5)
                    : const Color(0xFFB91C1C),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStrengthMeter(
    BuildContext context,
    PasswordStrengthResult strength,
  ) {
    final activeColor = _strengthColor(strength.level);
    return Column(
      key: const Key('forgot_password_strength_meter'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'Password Strength',
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                color: context.textSec,
              ),
            ),
            Text(
              strength.label,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w800,
                color: activeColor,
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Row(
          children: List.generate(4, (index) {
            final bool filled = index < strength.score;
            return Expanded(
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                height: 5,
                margin: EdgeInsets.only(right: index < 3 ? 6 : 0),
                decoration: BoxDecoration(
                  color: filled
                      ? activeColor
                      : context.crispBorder.withValues(alpha: 0.8),
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            );
          }),
        ),
      ],
    );
  }

  Widget _buildRequirementsCard({
    required BuildContext context,
    required bool ruleLength,
    required bool ruleCase,
    required bool ruleDigit,
    required bool ruleNotId,
    required bool ruleNoSpaces,
  }) {
    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: context.bgC,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: context.crispBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'PASSWORD REQUIREMENTS',
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.7,
              color: context.textSec,
            ),
          ),
          const SizedBox(height: 8),
          _buildRequirementRow(
            context,
            'At least 8 characters (up to 72)',
            ruleLength,
          ),
          const SizedBox(height: 5),
          _buildRequirementRow(
            context,
            'Uppercase (A–Z) and lowercase (a–z) letters',
            ruleCase,
          ),
          const SizedBox(height: 5),
          _buildRequirementRow(
            context,
            'At least one number (0–9)',
            ruleDigit,
          ),
          const SizedBox(height: 5),
          _buildRequirementRow(
            context,
            'Different from your Student ID',
            ruleNotId,
          ),
          const SizedBox(height: 5),
          _buildRequirementRow(
            context,
            'No leading or trailing spaces',
            ruleNoSpaces,
          ),
        ],
      ),
    );
  }

  Widget _buildRequirementRow(
    BuildContext context,
    String text,
    bool satisfied,
  ) {
    return Row(
      children: [
        Icon(
          satisfied ? LucideIcons.checkCircle2 : LucideIcons.circle,
          size: 14,
          color: satisfied ? AppTheme.success : context.textSec,
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            text,
            style: TextStyle(
              fontSize: 12,
              fontWeight: satisfied ? FontWeight.w700 : FontWeight.w500,
              color: satisfied ? context.textPri : context.textSec,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildFieldLabel(BuildContext context, String label) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11.5,
          color: context.textSec,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  InputDecoration _passwordFieldDecoration({
    required BuildContext context,
    required IconData icon,
    required String hintText,
    required bool obscured,
    required Key toggleKey,
    required VoidCallback onToggle,
  }) {
    return InputDecoration(
      prefixIcon: Icon(icon, size: 16, color: _accentIconColor(context)),
      suffixIcon: IconButton(
        key: toggleKey,
        tooltip: obscured ? 'Show password' : 'Hide password',
        icon: Icon(
          obscured ? LucideIcons.eyeOff : LucideIcons.eye,
          size: 18,
          color: context.textSec,
        ),
        onPressed: onToggle,
      ),
      hintText: hintText,
      filled: true,
      fillColor: context.bgC,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: context.crispBorder),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xFFFBC02D), width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppTheme.error),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: AppTheme.error, width: 2),
      ),
    );
  }
}
