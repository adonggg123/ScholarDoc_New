import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:tesdoc_project/services/academic_term_service.dart';
import 'package:tesdoc_project/services/document_ai_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('AcademicTermService and Normalization Tests', () {
    test('Academic Year normalization handles multiple formats and OCR typos', () {
      expect(AcademicTermService.normalizeYear('A.Y. 2026 - 2027'), '2026-2027');
      expect(AcademicTermService.normalizeYear('AY 2026–2027'), '2026-2027');
      expect(AcademicTermService.normalizeYear('AY 2026—2027'), '2026-2027');
      expect(AcademicTermService.normalizeYear('2026/2027'), '2026-2027');
      expect(AcademicTermService.normalizeYear('2026 - 27'), '2026-2027');
      expect(AcademicTermService.normalizeYear('2026-27'), '2026-2027');
      expect(AcademicTermService.normalizeYear('2026 to 2027'), '2026-2027');
      expect(AcademicTermService.normalizeYear('20 26 - 20 27'), '2026-2027'); // spaced digits
      expect(AcademicTermService.normalizeYear('Academic Year 2024-2025'), '2024-2025');
      expect(AcademicTermService.normalizeYear('2O26 - 2O27'), '2026-2027'); // OCR letter O
      expect(AcademicTermService.normalizeYear('2026'), '2026-2027'); // single year fallback
    });

    test('Semester normalization handles multiple formats, superscripts, and typos', () {
      expect(AcademicTermService.normalizeSemester('1st Semester'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('1st Sem'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('1stSem'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('First Semester'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('1°* Semester'), '1st Semester'); // OCR degree + asterisk
      expect(AcademicTermService.normalizeSemester('1* Semester'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('1º Sem'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('1 st Sem.'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('Sem 1'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('Sem. 1'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('Semester 1'), '1st Semester');
      expect(AcademicTermService.normalizeSemester('2nd Semester'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('2nd Sem'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('Second Sem'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('2°* Semester'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('2* Semester'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('Sem 2'), '2nd Semester');
      expect(AcademicTermService.normalizeSemester('Summer Term'), 'Summer / Midyear');
      expect(AcademicTermService.normalizeSemester('Midyear'), 'Summer / Midyear');
    });

    test('Term validation accurately approves exact match and harmless formatting differences', () {
      const activeTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      // 1. Exact match
      final matchResult = AcademicTermService.validateScannedTerm(
        detectedYear: 'A.Y. 2026 - 2027',
        detectedSemester: '1st Semester',
        targetTerm: activeTerm,
      );
      expect(matchResult.isValid, isTrue);
      expect(matchResult.isFlagged, isFalse);
      expect(matchResult.yearMatches, isTrue);
      expect(matchResult.semesterMatches, isTrue);
      expect(matchResult.statusTitle, 'Valid Current Sticker');

      // 2. Harmless formatting difference (e.g. 1st Sem and en-dash year)
      final normDiffResult = AcademicTermService.validateScannedTerm(
        detectedYear: '2026–2027',
        detectedSemester: '1st Sem',
        targetTerm: activeTerm,
      );
      expect(normDiffResult.isValid, isTrue);
      expect(normDiffResult.isFlagged, isFalse);
      expect(normDiffResult.yearMatches, isTrue);
      expect(normDiffResult.semesterMatches, isTrue);

      // 3. Outdated year (e.g. 2024-2025)
      final expiredResult = AcademicTermService.validateScannedTerm(
        detectedYear: 'A.Y. 2024 - 2025',
        detectedSemester: '1st Semester',
        targetTerm: activeTerm,
      );
      expect(expiredResult.isValid, isFalse);
      expect(expiredResult.isFlagged, isTrue);
      expect(expiredResult.yearMatches, isFalse);
      expect(expiredResult.statusTitle, contains('Expired'));

      // 4. Semester mismatch (e.g. 2nd Sem instead of 1st)
      final semMismatchResult = AcademicTermService.validateScannedTerm(
        detectedYear: 'A.Y. 2026 - 2027',
        detectedSemester: '2nd Semester',
        targetTerm: activeTerm,
      );
      expect(semMismatchResult.isValid, isFalse);
      expect(semMismatchResult.isFlagged, isTrue);
      expect(semMismatchResult.yearMatches, isTrue);
      expect(semMismatchResult.semesterMatches, isFalse);
      expect(semMismatchResult.statusTitle, 'Semester Mismatch');

      // 5. Unreadable semester with valid year
      final unreadableSemResult = AcademicTermService.validateScannedTerm(
        detectedYear: '2026-2027',
        detectedSemester: null,
        targetTerm: activeTerm,
      );
      expect(unreadableSemResult.isValid, isFalse);
      expect(unreadableSemResult.statusTitle, 'Semester Unreadable');

      // 6. Unreadable year with valid semester
      final unreadableYearResult = AcademicTermService.validateScannedTerm(
        detectedYear: null,
        detectedSemester: '1st Semester',
        targetTerm: activeTerm,
      );
      expect(unreadableYearResult.isValid, isFalse);
      expect(unreadableYearResult.statusTitle, 'Academic Year Unreadable');

      // 7. Missing sticker entirely
      final missingResult = AcademicTermService.validateScannedTerm(
        detectedYear: null,
        detectedSemester: null,
        targetTerm: activeTerm,
      );
      expect(missingResult.isValid, isFalse);
      expect(missingResult.isFlagged, isTrue);
      expect(missingResult.statusTitle, contains('Missing'));
    });
  });

  group('DocumentAIScannerService Text Parsing Tests', () {
    test('Parses USTP ID Validation sticker text accurately', () {
      const stickerOcrText = '''
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: stickerOcrText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.hasValidationStamp, isTrue);
      expect(result.registrarText, contains('Campus Registrar'));
      expect(result.termValidation.isValid, isTrue);
      expect(result.termValidation.isFlagged, isFalse);
      expect(result.confidence, greaterThanOrEqualTo(0.85));
      expect(result.isValid, isTrue);
      expect(result.errorMessage, isNull);
    });

    test('Parses real-world OCR text containing degree symbol 1°* Semester and VALID: tag', () {
      const realWorldOcrText = '''
        UST P
        OROQUIETA
        1°* Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALID:
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: realWorldOcrText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.hasValidationStamp, isTrue);
      expect(result.termValidation.isValid, isTrue);
      expect(result.isValid, isTrue);
      expect(result.errorMessage, isNull);
    });

    test('Approves back ID when sticker matches, even if card does not print birthdate', () {
      const stickerOnlyText = '''
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      // Student has birthdate on file, but physical card sticker has no DOB printed
      final result = DocumentAIScannerService.parseStickerText(
        rawText: stickerOnlyText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
        expectedBirthdate: '2003-10-24',
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.birthdateMatches, isTrue); // Not a mismatch because no conflicting DOB was detected
      expect(result.isValid, isTrue); // Passes validation check!
      expect(result.errorMessage, isNull);
    });

    test('Flags genuine birthdate mismatch if a contradicting birthdate is detected on card', () {
      const cardWithWrongDob = '''
        STUDENT NO: 2023-45678
        DOB: 10/15/2000
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: cardWithWrongDob,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
        expectedBirthdate: '2003-10-24', // Registered is 2003, but card says 2000
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.birthdateMatches, isFalse);
      expect(result.isValid, isFalse); // Flagged due to actual DOB conflict
      expect(result.errorMessage, contains('does not match'));
    });

    test('Approves when matching birthdate is detected on back of ID', () {
      const cardWithMatchingDob = '''
        STUDENT NO: 2023-45678
        DOB: 10/24/2003
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: cardWithMatchingDob,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
        expectedBirthdate: '2003-10-24',
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.birthdateMatches, isTrue);
      expect(result.isValid, isTrue);
      expect(result.errorMessage, isNull);
    });

    test('Works for other school periods and formats (e.g. 2nd Sem 2025-2026)', () {
      const text2 = '''
        USTP OROQUIETA
        2nd Semester A.Y. 2025 - 2026
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm2 = AcademicTerm(academicYear: '2025-2026', semester: '2nd Semester');

      final result2 = DocumentAIScannerService.parseStickerText(
        rawText: text2,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm2,
      );

      expect(result2.stickerFound, isTrue);
      expect(result2.academicYear, '2025-2026');
      expect(result2.semester, '2nd Semester');
      expect(result2.termValidation.isValid, isTrue);
      expect(result2.isValid, isTrue);
    });

    test('Rejects AY 2026-2027 sticker when system is set to AY 2024-2025, 1st Semester', () {
      const stickerOcrText = '''
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2024-2025', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: stickerOcrText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.termValidation.isValid, isFalse);
      expect(result.isValid, isFalse);
      expect(result.errorMessage, contains('does not match the active school period'));
    });

    test('Rejects AY 2024-2025 sticker when system is set to AY 2026-2027, 1st Semester', () {
      const stickerOcrText = '''
        USTP OROQUIETA
        1st Semester A.Y. 2024 - 2025
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';

      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: stickerOcrText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2024-2025');
      expect(result.semester, '1st Semester');
      expect(result.termValidation.isValid, isFalse);
      expect(result.isValid, isFalse);
      expect(result.errorMessage, contains('expired'));
    });

    test('Prevents false positives on random numbers like Page 1 of 2', () {
      const randomText = 'USTP Student Handbook Page 1 of 2 Rules and Regulations';
      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: randomText,
        engineUsed: 'High-Accuracy Document OCR',
        targetTerm: targetTerm,
      );

      expect(result.semester, isNull);
      expect(result.termValidation.isValid, isFalse);
    });

    test('Ignores preceding student numbers and dates, correctly prioritizing academic year', () {
      const cardBackText = '''
        STUDENT NO: 2023-45678
        BIRTHDATE: 2004-10-15
        EMERGENCY CONTACT: 0917-202-4567
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        RIZALYN P. ALPANTE, LPT
        Campus Registrar - Designate
        VALIDATED
      ''';
      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: cardBackText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.stickerFound, isTrue);
      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.termValidation.isValid, isTrue);
      expect(result.isValid, isTrue);
    });

    test('Prevents address text like 2nd Floor from falsely triggering 2nd Semester', () {
      const addressText = '''
        USTP OROQUIETA CAMPUS
        2nd Floor Admin Building, Mobod
        1st Semester A.Y. 2026 - 2027
        VALIDATED
      ''';
      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      final result = DocumentAIScannerService.parseStickerText(
        rawText: addressText,
        engineUsed: 'Google Document AI',
        targetTerm: targetTerm,
      );

      expect(result.academicYear, '2026-2027');
      expect(result.semester, '1st Semester');
      expect(result.termValidation.isValid, isTrue);
      expect(result.isValid, isTrue);
    });

    test('Correctly extracts variations like 1 st Sem, Ist Sem, and 2* Semester', () {
      const sample1 = 'USTP 1 st Sem. AY 2026-2027 VALIDATED';
      const sample2 = 'USTP Ist Semester AY 2026-27 VALIDATED';
      const sample3 = 'USTP 2* Semester A.Y. 2025 - 2026 VALIDATED';

      final r1 = DocumentAIScannerService.parseStickerText(
        rawText: sample1,
        engineUsed: 'Google Document AI',
        targetTerm: const AcademicTerm(academicYear: '2026-2027', semester: '1st Semester'),
      );
      expect(r1.academicYear, '2026-2027');
      expect(r1.semester, '1st Semester');
      expect(r1.termValidation.isValid, isTrue);
      expect(r1.isValid, isTrue);

      final r2 = DocumentAIScannerService.parseStickerText(
        rawText: sample2,
        engineUsed: 'Google Document AI',
        targetTerm: const AcademicTerm(academicYear: '2026-2027', semester: '1st Semester'),
      );
      expect(r2.academicYear, '2026-2027');
      expect(r2.semester, '1st Semester');
      expect(r2.termValidation.isValid, isTrue);
      expect(r2.isValid, isTrue);

      final r3 = DocumentAIScannerService.parseStickerText(
        rawText: sample3,
        engineUsed: 'Google Document AI',
        targetTerm: const AcademicTerm(academicYear: '2025-2026', semester: '2nd Semester'),
      );
      expect(r3.academicYear, '2025-2026');
      expect(r3.semester, '2nd Semester');
      expect(r3.termValidation.isValid, isTrue);
      expect(r3.isValid, isTrue);
    });

    test('ROI cropping executes without error on local sticker asset', () async {
      final file = File('assets/610fa119-da65-4d5d-bd6e-ed56bbcd1dc7.jpg');
      if (await file.exists()) {
        final bytes = await file.readAsBytes();
        final cropped = await DocumentAIScannerService.cropUpperStickerROI(bytes);
        expect(cropped, isNotEmpty);
      }
    });

    test('Front ID Name Verification handles inverted name format (Last, First Middle vs First Middle Last)', () {
      const idCardText = '''
        UNIVERSITY OF SCIENCE AND TECHNOLOGY OF SOUTHERN PHILIPPINES
        STUDENT IDENTIFICATION CARD
        JUDE ESIDORE JARIOL
        ID NUMBER: 2023305322
        COURSE: BSIT
      ''';

      final res = DocumentAIScannerService.verifyNameLocally(
        idCardText,
        'JARIOL, JUDE ESIDORE Z.',
      );
      expect(res.matches, isTrue);
      expect(res.confidence, greaterThanOrEqualTo(0.60));
    });

    test('Front ID Name Verification handles common OCR character substitutions (e.g. 0 for O)', () {
      const ocrNoisyText = '''
        USTP STUDENT
        JUDE E. JARI0L
        COLLEGE OF INFORMATION TECHNOLOGY
      ''';

      final res = DocumentAIScannerService.verifyNameLocally(
        ocrNoisyText,
        'JARIOL, JUDE ESIDORE',
      );
      expect(res.matches, isTrue);
    });

    test('Front ID Name Verification rejects completely different person or wrong surname', () {
      const idCardText = '''
        UNIVERSITY OF SCIENCE AND TECHNOLOGY
        MARIA CLARA SANTOS
        ID NO: 2023100200
      ''';

      final res = DocumentAIScannerService.verifyNameLocally(
        idCardText,
        'JARIOL, JUDE ESIDORE',
      );
      expect(res.matches, isFalse);

      const wrongSurnameText = '''
        STUDENT ID
        JUDE SMITH
        ID NO: 2023100200
      ''';
      final res2 = DocumentAIScannerService.verifyNameLocally(
        wrongSurnameText,
        'JARIOL, JUDE ESIDORE',
      );
      expect(res2.matches, isFalse);
    });

    test('Dynamic configuration validation: Approves ONLY when detected AY and Semester match configured settings', () {
      const stickerText2024 = '''
        USTP OROQUIETA
        2nd Semester A.Y. 2024 - 2025
        VALIDATED
        Campus Registrar
      ''';

      // Config 1: System configured to 2024-2025, 2nd Semester
      const config2024 = AcademicTerm(academicYear: '2024-2025', semester: '2nd Semester');
      final resultApproved = DocumentAIScannerService.parseStickerText(
        rawText: stickerText2024,
        engineUsed: 'Document AI OCR',
        targetTerm: config2024,
      );
      expect(resultApproved.isValid, isTrue, reason: 'Must be approved when matching configured 2024-2025 2nd Sem');
      expect(resultApproved.termValidation.yearMatches, isTrue);
      expect(resultApproved.termValidation.semesterMatches, isTrue);

      // Config 2: System dynamically configured/advanced to 2026-2027, 1st Semester
      const config2026 = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');
      final resultRejected = DocumentAIScannerService.parseStickerText(
        rawText: stickerText2024,
        engineUsed: 'Document AI OCR',
        targetTerm: config2026,
      );
      expect(resultRejected.isValid, isFalse, reason: 'Must be rejected when system requires 2026-2027 1st Sem');
      expect(resultRejected.termValidation.yearMatches, isFalse);
      expect(resultRejected.termValidation.semesterMatches, isFalse);
      expect(resultRejected.termValidation.isFlagged, isTrue);

      // Config 3: System configured to 2024-2025, but 1st Semester (semester mismatch)
      const config2024Sem1 = AcademicTerm(academicYear: '2024-2025', semester: '1st Semester');
      final resultSemMismatch = DocumentAIScannerService.parseStickerText(
        rawText: stickerText2024,
        engineUsed: 'Document AI OCR',
        targetTerm: config2024Sem1,
      );
      expect(resultSemMismatch.isValid, isFalse);
      expect(resultSemMismatch.termValidation.yearMatches, isTrue);
      expect(resultSemMismatch.termValidation.semesterMatches, isFalse);
      expect(resultSemMismatch.termValidation.statusTitle, contains('Semester Mismatch'));

      // Config 4: System configured to 2025-2026, 2nd Semester (year mismatch)
      const config2025Sem2 = AcademicTerm(academicYear: '2025-2026', semester: '2nd Semester');
      final resultYearMismatch = DocumentAIScannerService.parseStickerText(
        rawText: stickerText2024,
        engineUsed: 'Document AI OCR',
        targetTerm: config2025Sem2,
      );
      expect(resultYearMismatch.isValid, isFalse);
      expect(resultYearMismatch.termValidation.yearMatches, isFalse);
      expect(resultYearMismatch.termValidation.semesterMatches, isTrue);
    });

    test('Preserves birthdate verification alongside sticker validation', () {
      const stickerWithDobText = '''
        USTP OROQUIETA
        1st Semester A.Y. 2026 - 2027
        VALIDATED
        DATE OF BIRTH: 10/24/2003
      ''';
      const targetTerm = AcademicTerm(academicYear: '2026-2027', semester: '1st Semester');

      // Matching birthdate
      final matchingResult = DocumentAIScannerService.parseStickerText(
        rawText: stickerWithDobText,
        engineUsed: 'Document AI OCR',
        targetTerm: targetTerm,
        expectedBirthdate: '2003-10-24',
      );
      expect(matchingResult.isValid, isTrue);
      expect(matchingResult.birthdateMatches, isTrue);

      // Conflicting birthdate
      final mismatchResult = DocumentAIScannerService.parseStickerText(
        rawText: stickerWithDobText,
        engineUsed: 'Document AI OCR',
        targetTerm: targetTerm,
        expectedBirthdate: '2000-01-01',
      );
      expect(mismatchResult.isValid, isFalse);
      expect(mismatchResult.birthdateMatches, isFalse);
    });

    test('currentTermNotifier notifies listeners and revalidateWithTerms reacts to live admin updates', () async {
      final observedTerms = <AcademicTerm>[];
      void listener() {
        observedTerms.add(AcademicTermService.currentTermNotifier.value);
      }

      AcademicTermService.currentTermNotifier.addListener(listener);
      try {
        await AcademicTermService.setActiveTerm(
          academicYear: '2025-2026',
          semester: '2nd Semester',
        );
        expect(AcademicTermService.currentTerm.academicYear, '2025-2026');
        expect(AcademicTermService.currentTerm.semester, '2nd Semester');
        expect(AcademicTermService.currentTermNotifier.value, AcademicTermService.currentTerm);

        const stickerText = '''
          USTP OROQUIETA
          2nd Semester A.Y. 2025 - 2026
          VALIDATED
          Campus Registrar
        ''';
        final initialScan = DocumentAIScannerService.parseStickerText(
          rawText: stickerText,
          engineUsed: 'Document AI OCR',
          targetTerm: AcademicTermService.currentTerm,
        );
        expect(initialScan.isValid, isTrue);

        // Admin updates active term to 2026-2027 1st Semester
        await AcademicTermService.setActiveTerm(
          academicYear: '2026-2027',
          semester: '1st Semester',
        );
        expect(
          observedTerms.any(
            (t) => t.academicYear == '2026-2027' && t.semester == '1st Semester',
          ),
          isTrue,
        );

        // Re-validating previously scanned sticker against the updated admin term must reject it
        final revalidated = DocumentAIScannerService.revalidateWithTerms(
          initialScan,
          targetTerm: AcademicTermService.currentTerm,
        );
        expect(revalidated.isValid, isFalse);
        expect(revalidated.termValidation.currentTerm.academicYear, '2026-2027');
        expect(revalidated.termValidation.currentTerm.semester, '1st Semester');

        // Reverting back to 2025-2026 2nd Semester re-validates it as valid
        await AcademicTermService.setActiveTerm(
          academicYear: '2025-2026',
          semester: '2nd Semester',
        );
        final revalidatedAgain = DocumentAIScannerService.revalidateWithTerms(
          revalidated,
          targetTerm: AcademicTermService.currentTerm,
        );
        expect(revalidatedAgain.isValid, isTrue);
      } finally {
        AcademicTermService.currentTermNotifier.removeListener(listener);
      }
    });
  });
}
